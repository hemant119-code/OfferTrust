import { readFileSync } from "node:fs";
import "regenerator-runtime/runtime";
import fontkit from "@pdf-lib/fontkit";
import { describe, expect, it } from "vitest";
import { extractText, getDocumentProxy } from "unpdf";
import { createOfferPdf, scriptRuns, unprintableCharacters } from "../lib/offer-pdf";
import type { SignedFields } from "../lib/crypto";

const offer: SignedFields = {
  offerCode: "OT-2026-ABCDEF",
  companyId: "company",
  issuedById: "recruiter",
  candidateEmail: "ananya@student.test",
  candidateName: "अनन्या क्षत्रिय",
  role: "Software Development Engineer",
  location: "पुणे, महाराष्ट्र",
  ctc: 1_600_000,
  fixed: 1_400_000,
  variable: 200_000,
  joiningBonus: 0,
  currency: "INR",
  createdAt: new Date("2026-11-29T00:00:00Z"),
  joiningDate: new Date("2027-04-01T00:00:00Z"),
  expiresAt: new Date("2027-03-01T23:59:59Z"),
  documentSha256: null,
};

/** Text of the generated PDF with whitespace collapsed, as a reader of the document would see it. */
async function pdfText(fields: SignedFields) {
  const pdf = await createOfferPdf(
    fields,
    { brandName: "Acme Technologies", neverChargesFees: true },
    "https://offertrust.example",
  );
  const { text } = await extractText(await getDocumentProxy(new Uint8Array(pdf)), { mergePages: true });
  return { pdf, text: text.normalize("NFC").replace(/\s+/g, " ") };
}

describe("offer PDF rendering", () => {
  it("splits mixed text into per-script runs", () => {
    expect(scriptRuns("Candidate: अनन्या Rao")).toEqual([
      { text: "Candidate: ", devanagari: false },
      { text: "अनन्या", devanagari: true },
      { text: " Rao", devanagari: false },
    ]);
  });

  it("prints Devanagari and accented Latin names instead of question marks", async () => {
    const { text, pdf } = await pdfText({ ...offer, candidateName: `${offer.candidateName} Zoë` });
    expect(text).not.toContain("?");
    expect(text).toContain("Candidate: अनन्या");
    expect(text).toContain("Location: पुणे, महाराष्ट्र");
    expect(text).toContain("Zoë");
    expect(text).toContain("https://offertrust.example/verify/OT-2026-ABCDEF");
    // Subsetting keeps the document small even with four embedded fonts.
    expect(pdf.length).toBeLessThan(200_000);
  });

  it("shapes Devanagari: conjuncts become ligatures and the i-matra moves before its consonant", () => {
    // Text extraction returns glyphs in visual order, so shaping is checked on the layout itself.
    const font = fontkit.create(readFileSync("assets/fonts/NotoSansDevanagari-Regular.ttf"));
    // Glyph names exist at runtime but are missing from @pdf-lib/fontkit's type definitions.
    const glyphs = font.layout("क्षत्रिय").glyphs.map((glyph) => (glyph as unknown as { name: string }).name);
    expect(glyphs[0]).toBe("k_ssa-deva");
    expect(glyphs.findIndex((name) => name.startsWith("iMatra"))).toBeLessThan(
      glyphs.findIndex((name) => name.startsWith("t_ra")),
    );
  });

  it("keeps long fields on one line", async () => {
    const { text } = await pdfText({ ...offer, role: "Principal ".repeat(10).trim() });
    expect(text).toContain(`Role: ${"Principal ".repeat(10).trim()}`);
  });

  it("reports characters neither font can draw, so issuance can refuse them", async () => {
    expect(await unprintableCharacters(["अनन्या", "Zoë Ñúñez", "₹"])).toEqual([]);
    expect(await unprintableCharacters(["名前"])).toEqual(["名", "前"]);
  });
});
