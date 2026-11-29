import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export const demoSamples = {
  "edited-acme.pdf": [
    "Acme Technologies",
    "Candidate: Ravi Shah",
    "Role: Software Development Engineer",
    "Location: Pune",
    "Annual CTC: INR 26,00,000",
    "Fixed: INR 24,00,000",
    "Variable: INR 2,00,000",
    "Offer ID: OT-2026-ACME23",
  ],
  "fee-demand-acme.pdf": scamLines("Acme Technologies", "hr@acme-careers.co"),
  "fee-demand-globex.pdf": scamLines("Globex Systems", "globex.recruiting@gmail.com"),
  "unconfirmed-initech.pdf": [
    "Initech Labs",
    "Candidate: Ravi Shah",
    "Role: Product Analyst",
    "Location: Pune",
    "Annual CTC: INR 12,00,000",
    "Fixed: INR 10,00,000",
    "Variable: INR 2,00,000",
    "Joining date: 2027-04-15",
    "Offer expires: 2027-03-15",
    "Contact: talent@initech.test",
  ],
};

/** A fictional scam letter with a fee demand, 24-hour urgency and WhatsApp contact for the given sender. */
function scamLines(company: string, contact: string) {
  return [
    company,
    "Candidate: Demo Applicant",
    "Role: Graduate Operations Associate",
    "Location: Pune",
    "Annual CTC: 14 LPA",
    "Fixed: 12 LPA",
    "Variable: 2 LPA",
    "Joining date: 2027-04-15",
    "Offer expires: 2027-03-15",
    "A refundable registration fee of INR 2,500 is required.",
    "Complete the transfer within 24 hours to reserve your position.",
    "Reply with a receipt and contact the recruiter on WhatsApp.",
    "After payment we will send the onboarding schedule and training instructions.",
    `HR contact: ${contact}`,
  ];
}

/**
 * Renders sample lines as a one-page PDF marked as fictional. Creation and modification dates are fixed
 * and equal, so the samples do not trip the date part of the PDF edit check.
 */
export async function demoPdf(lines: string[]) {
  const pdf = await PDFDocument.create();
  const timestamp = new Date("2026-11-29T00:00:00.000Z");
  pdf.setCreationDate(timestamp);
  pdf.setModificationDate(timestamp);
  const page = pdf.addPage([595, 842]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const heading = await pdf.embedFont(StandardFonts.HelveticaBold);
  page.drawText("OFFERTRUST DEMO - FICTIONAL TEST DOCUMENT", {
    x: 44,
    y: 785,
    size: 11,
    font: heading,
    color: rgb(0.58, 0.15, 0.1),
  });
  lines.forEach((line, index) =>
    page.drawText(line, {
      x: 44,
      y: 742 - 22 * index,
      size: 11,
      font: index ? regular : heading,
    }),
  );
  return pdf.save();
}
