import { describe, expect, it } from "vitest";
import { demoSamples } from "../lib/demo-samples";
import {
  extractOfferFields,
  identifyCompany,
  reviewRules,
  summarizeRisk,
  templateSimilarity,
  templateSketch,
} from "../lib/fraud-rules";

const acme = {
  brandName: "Acme Technologies",
  legalName: "Acme Technologies",
  officialDomains: ["acme.test"],
  status: "VERIFIED",
  neverChargesFees: true,
};

describe("offer letter risk rules", () => {
  it("extracts LPA and Indian-format dates, and explains a fee and lookalike recruitment domain", () => {
    const text = [...demoSamples["fee-demand-acme.pdf"], "Joining date: 15/04/2027"]
      .join("\n")
      .replace("Joining date: 2027-04-15\n", "");
    const fields = extractOfferFields(text);
    const company = identifyCompany(text, [acme]);
    const risk = summarizeRisk(
      reviewRules({
        text,
        fields,
        company,
        blacklistedDomains: ["acme-careers.co"],
        hrEmails: [],
        edited: false,
      }),
    );
    expect(company).toBe(acme);
    expect(fields).toMatchObject({ ctc: 1_400_000, fixed: 1_200_000, joiningDate: "2027-04-15" });
    expect(risk.highRisk).toBe(true);
    expect(risk.score).toBe(100);
    expect(risk.signals.map(({ code }) => code)).toEqual(
      expect.arrayContaining([
        "FEE_DEMAND",
        "LOOKALIKE_DOMAIN",
        "BLACKLISTED_IDENTIFIER",
        "COMPANY_NEVER_CHARGES",
      ]),
    );
  });

  it("does not flag an official statement that the employer never charges a fee", () => {
    const text =
      "Acme Technologies never charges candidates any registration fee.\nHR contact: priya.hr@acme.test";
    const signals = reviewRules({
      text,
      fields: extractOfferFields(text),
      company: acme,
      blacklistedDomains: [],
      hrEmails: ["priya.hr@acme.test"],
      edited: false,
    });
    expect(signals).toEqual([]);
  });

  it("recognizes the same template under a different employer and contact", () => {
    const acmeSketch = templateSketch(demoSamples["fee-demand-acme.pdf"].join("\n"), ["Acme Technologies"]);
    const globexSketch = templateSketch(demoSamples["fee-demand-globex.pdf"].join("\n"), ["Globex Systems"]);
    const different = templateSketch(demoSamples["unconfirmed-initech.pdf"].join("\n"), ["Initech Labs"]);
    expect(templateSimilarity(acmeSketch, globexSketch)).toBeGreaterThanOrEqual(0.85);
    expect(templateSimilarity(acmeSketch, different)).toBeLessThan(0.85);
  });
});
