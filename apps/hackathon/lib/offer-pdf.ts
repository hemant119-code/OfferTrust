import { readFile } from "node:fs/promises";
import path from "node:path";
// fontkit's Indic shaper (used for Devanagari) is compiled with generators that expect this global.
import "regenerator-runtime/runtime";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont } from "pdf-lib";
import QRCode from "qrcode";
import type { SignedFields } from "./crypto";

const fontDirectory = path.join(process.cwd(), "assets", "fonts");
const fontFiles = {
  latin: "NotoSans-Regular.ttf",
  latinBold: "NotoSans-Bold.ttf",
  devanagari: "NotoSansDevanagari-Regular.ttf",
  devanagariBold: "NotoSansDevanagari-Bold.ttf",
} as const;
type FontBytes = Record<keyof typeof fontFiles, Uint8Array>;

// Read once per server instance; the files are bundled through outputFileTracingIncludes.
let fontBytes: Promise<FontBytes> | undefined;
function loadFontBytes() {
  fontBytes ??= Promise.all(
    Object.entries(fontFiles).map(async ([key, file]) => [
      key,
      await readFile(path.join(fontDirectory, file)),
    ]),
  ).then((entries) => Object.fromEntries(entries) as FontBytes);
  return fontBytes;
}

// Devanagari block, Devanagari Extended, and the joiners and vedic marks used inside Devanagari words.
const devanagariRun = /[\u0900-\u097F\uA8E0-\uA8FF\u1CD0-\u1CFF\u200C\u200D]+/gu;

/**
 * Splits text into runs that each use one font: Devanagari runs (shaped by the Devanagari font, so
 * conjuncts and vowel signs render correctly) and everything else (Noto Sans: Latin, Latin-1, ₹ and more).
 */
export function scriptRuns(text: string) {
  const runs: { text: string; devanagari: boolean }[] = [];
  let index = 0;
  for (const match of text.matchAll(devanagariRun)) {
    if (match.index > index) runs.push({ text: text.slice(index, match.index), devanagari: false });
    runs.push({ text: match[0], devanagari: true });
    index = match.index + match[0].length;
  }
  if (index < text.length) runs.push({ text: text.slice(index), devanagari: false });
  return runs;
}

/**
 * Characters in the given values that neither bundled font can draw. Issuance refuses such values rather
 * than printing "?" in a signed document, because the signature would then vouch for the wrong text.
 */
export async function unprintableCharacters(values: string[]) {
  const document = await PDFDocument.create();
  document.registerFontkit(fontkit);
  const bytes = await loadFontBytes();
  const [latin, devanagari] = await Promise.all([
    document.embedFont(bytes.latin, { subset: true }),
    document.embedFont(bytes.devanagari, { subset: true }),
  ]);
  const missing = new Set<string>();
  for (const value of values) {
    for (const run of scriptRuns(value)) {
      const font = run.devanagari ? devanagari : latin;
      const supported = new Set(font.getCharacterSet());
      for (const character of run.text) {
        const code = character.codePointAt(0)!;
        // Joiners have no glyph of their own; they only steer shaping.
        if (code === 0x200c || code === 0x200d) continue;
        if (!supported.has(code)) missing.add(character);
      }
    }
  }
  return [...missing];
}

/** Renders the one-page offer letter with a QR code linking to its public /verify page. */
export async function createOfferPdf(
  offer: SignedFields,
  company: { brandName: string; neverChargesFees: boolean },
  origin: string,
) {
  const document = await PDFDocument.create();
  document.registerFontkit(fontkit);
  document.setTitle(`OfferTrust ${offer.offerCode}`);
  document.setSubject("Recruitment offer");
  const page = document.addPage([595, 842]);
  const bytes = await loadFontBytes();
  // Subsetting keeps each PDF small: only the glyphs actually drawn are embedded.
  const [latin, latinBold, devanagari, devanagariBold] = await Promise.all(
    [bytes.latin, bytes.latinBold, bytes.devanagari, bytes.devanagariBold].map((font) =>
      document.embedFont(font, { subset: true }),
    ),
  );
  const green = rgb(0.09, 0.31, 0.24);
  const ink = rgb(0.12, 0.18, 0.15);
  const left = 52;
  const maxWidth = 490;

  /**
   * Draws one line, switching fonts per script run. A line wider than the page is scaled down (to 8 pt at
   * the smallest) instead of wrapping into the line below it.
   */
  const draw = (line: string, y: number, size = 12, heading = false) => {
    const runs = scriptRuns(line).map((run) => ({
      ...run,
      font: (run.devanagari
        ? heading
          ? devanagariBold
          : devanagari
        : heading
          ? latinBold
          : latin) as PDFFont,
    }));
    const width = (fontSize: number) =>
      runs.reduce((total, run) => total + run.font.widthOfTextAtSize(run.text, fontSize), 0);
    const fitted = Math.max(8, Math.min(size, (size * maxWidth) / Math.max(width(size), 1)));
    let x = left;
    for (const run of runs) {
      page.drawText(run.text, { x, y, size: fitted, font: run.font, color: heading ? green : ink });
      x += run.font.widthOfTextAtSize(run.text, fitted);
    }
  };

  const money = new Intl.NumberFormat("en-IN");
  page.drawRectangle({ x: 0, y: 830, width: 595, height: 12, color: green });
  draw(company.brandName, 756, 24, true);
  draw("Employment offer", 718, 17, true);
  draw(`Candidate: ${offer.candidateName}`, 674);
  draw(`Role: ${offer.role}`, 649);
  draw(`Location: ${offer.location}`, 624);
  draw(`Annual CTC: INR ${money.format(offer.ctc)}`, 577);
  draw(`Fixed: INR ${money.format(offer.fixed)}    Variable: INR ${money.format(offer.variable)}`, 552);
  if (offer.joiningBonus) draw(`Joining bonus: INR ${money.format(offer.joiningBonus)}`, 527);
  draw(`Joining date: ${offer.joiningDate.toISOString().slice(0, 10)}`, 480);
  draw(`Offer expires: ${offer.expiresAt.toISOString().slice(0, 10)}`, 455);
  if (company.neverChargesFees) draw(`${company.brandName} never charges candidates any fee.`, 403);

  const verifyUrl = new URL(`/verify/${offer.offerCode}`, origin).toString();
  const qr = await document.embedPng(await QRCode.toBuffer(verifyUrl, { width: 256 }));
  page.drawImage(qr, { x: 46, y: 182, width: 106, height: 106 });
  draw(`Offer ID: ${offer.offerCode}`, 156, 14, true);
  draw(`Digitally signed by ${company.brandName} via OfferTrust`, 131);
  draw(verifyUrl, 109, 10);
  return document.save();
}
