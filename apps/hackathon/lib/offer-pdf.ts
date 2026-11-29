import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import QRCode from "qrcode";
import type { SignedFields } from "./crypto";

/** Standard PDF fonts cannot encode many Unicode characters, so anything outside printable ASCII becomes "?" instead of failing the render. */
function pdfText(value: string) {
  return value.replace(/[^\x20-\x7E]/g, "?");
}

/** Renders the one-page offer letter with a QR code linking to its public /verify page. */
export async function createOfferPdf(
  offer: SignedFields,
  company: { brandName: string; neverChargesFees: boolean },
  origin: string,
) {
  const document = await PDFDocument.create();
  document.setTitle(`OfferTrust ${offer.offerCode}`);
  document.setSubject("Recruitment offer");
  const page = document.addPage([595, 842]);
  const regular = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const green = rgb(0.09, 0.31, 0.24);
  const ink = rgb(0.12, 0.18, 0.15);
  const draw = (line: string, y: number, size = 12, heading = false) =>
    page.drawText(pdfText(line), {
      x: 52,
      y,
      size,
      font: heading ? bold : regular,
      color: heading ? green : ink,
      maxWidth: 490,
    });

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
