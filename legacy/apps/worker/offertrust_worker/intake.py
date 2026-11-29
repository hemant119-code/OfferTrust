import io
import re
import socket
import struct
from dataclasses import dataclass
from datetime import datetime

import cv2
import imagehash
import numpy as np
import pymupdf
import pytesseract
from PIL import Image, ImageOps
from pillow_heif import register_heif_opener

from offertrust import config

from .engine import Signal, signal

register_heif_opener(thumbnails=False)
Image.MAX_IMAGE_PIXELS = 18_000_000
REFERENCE = re.compile(r"(?i)(?:offer id\s*:\s*|/v/)([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})")


class UnsafeDocument(ValueError):
    pass


@dataclass
class Extraction:
    text: str
    phashes: list[str]
    signals: list[Signal]
    reference: str | None


def mime_type(data):
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[4:8] == b"ftyp" and data[8:12] in {b"heic", b"heix", b"hevc", b"hevx", b"mif1", b"msf1"}:
        return "image/heic"
    raise UnsafeDocument("Choose a PDF, PNG, JPG or HEIC file.")


def scan(data):
    if not config.CLAMAV:
        if config.DEMO:
            if b"EICAR-STANDARD-ANTIVIRUS-TEST-FILE" in data:
                raise UnsafeDocument("This file did not pass the malware scan.")
            return
        raise RuntimeError("Malware scanner unavailable")
    with socket.create_connection((config.CLAMAV, 3310), timeout=8) as conn:
        conn.sendall(b"zINSTREAM\x00")
        for start in range(0, len(data), 65536):
            chunk = data[start:start + 65536]
            conn.sendall(struct.pack(">I", len(chunk)) + chunk)
        conn.sendall(b"\x00" * 4)
        response = conn.makefile("rb").read(4096)
    if b"FOUND" in response:
        raise UnsafeDocument("This file did not pass the malware scan.")
    if not response.rstrip(b"\x00\n").endswith(b": OK"):
        raise RuntimeError("Malware scanner did not complete the scan")


def ocr(image):
    try:
        return pytesseract.image_to_string(image, timeout=4)
    except pytesseract.TesseractNotFoundError:
        if config.DEMO:
            return ""
        raise


def find_reference(text):
    match = REFERENCE.search(text)
    return match[1].lower() if match else None


def qr_reference(image):
    frame = image.convert("L")
    frame.thumbnail((1700, 1700))
    try:
        value, _, _ = cv2.QRCodeDetector().detectAndDecode(np.asarray(frame))
    except cv2.error:
        return None
    return find_reference(value)


def pdf_date(value):
    match = re.match(r"(?:D:)?(\d{14})", value or "")
    if match:
        try:
            return datetime.strptime(match[1], "%Y%m%d%H%M%S")
        except ValueError:
            pass
    return None


def pdf_signals(data, metadata):
    result = []
    maker = metadata.get("producer", "") + " " + metadata.get("creator", "")
    if re.search(r"ilovepdf|smallpdf|sejda|pdfescape", maker, re.I):
        result.append(signal("online_editor", "low", 7, "PDF metadata names an online editor."))
    if not maker.strip():
        result.append(signal("missing_metadata", "info", 0, "The PDF contains little document-creation metadata."))
    created, modified = pdf_date(metadata.get("creationDate")), pdf_date(metadata.get("modDate"))
    if created and modified and modified < created:
        result.append(signal("date_inconsistency", "medium", 13, "PDF modification metadata predates creation."))
    if len(re.findall(rb"(?m)^%%EOF\s*$", data)) > 1:
        result.append(signal("incremental_pdf", "low", 8, "The PDF contains incremental revisions. Normal edits or signatures can also cause this."))
    return result


def page_image(page, scale=150 / 72):
    if page.rect.width * page.rect.height * scale ** 2 > 18_000_000:
        scale = min(scale, (18_000_000 / (page.rect.width * page.rect.height)) ** .5)
    pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False, annots=False)
    return Image.frombytes("RGB", (pix.width, pix.height), pix.samples)


def extract(data, mime):
    if mime == "text/plain":
        text = data.decode()
        return Extraction(text, [], [], find_reference(text))
    if mime == "application/pdf":
        with pymupdf.open(stream=data, filetype="pdf") as doc:
            if doc.is_encrypted or not 1 <= len(doc) <= 20:
                raise UnsafeDocument("Use an unlocked PDF with no more than 20 pages.")
            signals = pdf_signals(data, doc.metadata or {})
            doc.scrub(embedded_files=True, javascript=True, remove_links=True, clean_pages=False,
                      hidden_text=False, redactions=False)
            pages, phashes = [], []
            ref, mixed = None, False
            for index, page in enumerate(doc):
                visible = page.get_text()[:40_000]
                image = page_image(page)
                if len(visible.strip()) < 25 and index < 5:
                    visible = ocr(image)
                spans = [line.get("spans", []) for block in page.get_text("dict", flags=pymupdf.TEXTFLAGS_TEXT)["blocks"]
                         for line in block.get("lines", [])]
                if any(len({span["font"].split("+")[-1] for span in line
                            if str(span["text"]).strip()}) >= 3 for line in spans):
                    mixed = True
                ref = ref or find_reference(visible) or (qr_reference(image) if index < 2 else None)
                phashes.append(str(imagehash.phash(image)))
                pages.append(visible)
            if mixed:
                signals.append(signal("mixed_fonts", "low", 7, "Some lines contain several different fonts."))
            return Extraction("\n".join(pages)[:100_000], phashes, signals, ref)
    with Image.open(io.BytesIO(data)) as original:
        if original.width * original.height > 18_000_000:
            raise UnsafeDocument("The image resolution exceeds 18 megapixels.")
        software = original.getexif().get(305)
        image = ImageOps.exif_transpose(original).convert("RGB")
        image.thumbnail((2300, 2300))
        text = ocr(image)
        signals = [signal("image_software", "info", 0, "Image metadata contains a software tag.")] if software else []
        return Extraction(text, [str(imagehash.phash(image))], signals, find_reference(text) or qr_reference(image))


def changed_regions(original, submitted):
    regions = []
    with pymupdf.open(stream=original, filetype="pdf") as before, pymupdf.open(stream=submitted, filetype="pdf") as after:
        for index in range(min(len(before), len(after), 10)):
            source = before[index].get_text("blocks", flags=pymupdf.TEXTFLAGS_TEXT)
            target = after[index].get_text("blocks", flags=pymupdf.TEXTFLAGS_TEXT)
            page = after[index].rect
            originals = {block[4].strip() for block in source}
            for block in target:
                if block[4].strip() and block[4].strip() not in originals and len(regions) < 20:
                    bounds = [round(value, 1) for value in
                              (100 * block[0] / page.width, 100 * block[1] / page.height,
                               100 * (block[2] - block[0]) / page.width, 100 * (block[3] - block[1]) / page.height)]
                    regions.append({"page": index + 1, "bounds": bounds})
    return regions
