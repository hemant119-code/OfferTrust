import { createHash } from "node:crypto";
import { z } from "zod";

const severity = z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);
export const fraudSignals = z.array(
  z.object({
    code: z.string(),
    severity,
    points: z.number(),
    message: z.string(),
  }),
);
export type Signal = z.infer<typeof fraudSignals>[number];

type Company = {
  brandName: string;
  legalName: string;
  officialDomains: string[];
  status: string;
  neverChargesFees: boolean;
};
// Consumer webmail domains, which a genuine employer's HR team would not use.
const freeEmail =
  /^(gmail\.com|yahoo\.[a-z.]+|outlook\.com|hotmail\.com|proton\.(me|mail|com)|protonmail\.com)$/;
// Any email address appearing in free text.
const emailPattern = /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}\b/gi;
// UPI payment handles with common Indian bank or wallet suffixes, such as name@okaxis.
const upiPattern = /\b[\w.-]+@(?:ybl|okaxis|oksbi|paytm|upi|ibl|axl|okhdfcbank)\b/i;
// Requests for the candidate to pay: fees, deposits, laptop charges, INR or UPI payments, bank transfers.
const feePattern =
  /\b(?:registration fee|training fee|security deposit|laptop charges?|refundable fee|pay(?:ment)?\s+(?:of\s+)?(?:inr|rs\.?|₹|via upi|a fee)|bank transfer)\b/i;

/** Reads the value of a "Label: value" line, where `names` is a regex alternation of label spellings. */
function field(text: string, names: string) {
  return (
    new RegExp(`(?:^|\\n)\\s*(?:${names})\\s*[:–-]\\s*([^\\n]{1,100})`, "i").exec(text)?.[1].trim() ?? ""
  );
}

/**
 * Parses the INR amount after a label, scaling LPA and lakh figures by 100,000.
 * Returns null for implausible values above ₹50 crore.
 */
function amount(text: string, label: string) {
  const match = new RegExp(
    `\\b(?:${label})\\s*(?:[:–=-]\\s*)?(?:INR|Rs\\.?|₹)?\\s*([\\d,]+(?:\\.\\d+)?)\\s*(LPA|lakhs?|lacs?)?`,
    "i",
  ).exec(text);
  if (!match) return null;
  const value = Math.round(Number(match[1].replaceAll(",", "")) * (match[2] ? 100_000 : 1));
  return Number.isSafeInteger(value) && value <= 500_000_000 ? value : null;
}

/**
 * Normalizes ISO, day-first numeric (DD/MM/YYYY, the Indian convention) or "15 April 2027" dates
 * to YYYY-MM-DD. Returns an empty string when the date is missing or not a real calendar day.
 */
function date(value: string) {
  const iso = /^\d{4}-\d{2}-\d{2}/.exec(value)?.[0];
  if (iso && z.iso.date().safeParse(iso).success) return iso;
  const numeric = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})/.exec(value);
  if (numeric) {
    const candidate = `${numeric[3]}-${numeric[2].padStart(2, "0")}-${numeric[1].padStart(2, "0")}`;
    return z.iso.date().safeParse(candidate).success ? candidate : "";
  }
  if (/^\d{1,2}\s+[a-z]{3,9}\s+\d{4}$/i.test(value) && Number.isFinite(Date.parse(value))) {
    return new Date(value).toISOString().slice(0, 10);
  }
  return "";
}

/** Pulls the structured fields the fraud rules need out of raw letter text. */
export function extractOfferFields(text: string) {
  return {
    role: field(text, "role|position|job title|designation"),
    location: field(text, "location|office").slice(0, 85),
    ctc: amount(text, "annual\\s+ctc|ctc|total compensation"),
    fixed: amount(text, "fixed(?: salary| pay)?"),
    variable: amount(text, "variable(?: salary| pay)?"),
    joiningDate: date(field(text, "joining date|start date")),
    expiresAt: date(field(text, "offer expires|expiry date|valid until")),
    emails: [...new Set((text.match(emailPattern) ?? []).map((email) => email.toLowerCase()))],
    // OfferTrust IDs: OT-2026- followed by six base32 characters (A-Z, 2-7).
    offerCode: text.match(/\bOT-2026-[A-Z2-7]{6}\b/i)?.[0].toUpperCase(),
  };
}

/**
 * Finds the employer named in the letter by a whole-word match on brand or legal name. Names shorter than
 * four characters are ignored, and the longest match wins so a specific name beats a generic one.
 */
export function identifyCompany<T extends Company>(text: string, companies: T[]) {
  const body = text.toLowerCase().replace(/[^a-z\d]+/g, " ");
  const names = companies.flatMap((company) =>
    [company.brandName, company.legalName].map((value) => ({
      company,
      value: value
        .toLowerCase()
        .replace(/[^a-z\d]+/g, " ")
        .trim(),
    })),
  );
  return names
    .filter(({ value }) => value.length >= 4 && ` ${body} `.includes(` ${value} `))
    .sort((a, b) => b.value.length - a.value.length)[0]?.company;
}

/** Levenshtein edit distance, used to spot contact domains a typo or two away from an official one. */
function editDistance(left: string, right: string) {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (const [index, character] of [...left].entries()) {
    const row = [index + 1];
    for (const [otherIndex, other] of [...right].entries()) {
      row.push(
        Math.min(
          row[otherIndex] + 1,
          previous[otherIndex + 1] + 1,
          previous[otherIndex] + Number(character !== other),
        ),
      );
    }
    previous = row;
  }
  return previous[right.length];
}

/**
 * Reduces a domain to its name label for lookalike comparison: strips recruitment suffixes such as
 * "-careers" or "-hr" and folds look-alike characters (rn to m, 0 to o, 1 to l).
 * For example "acrne-careers.co" compares as "acme".
 */
function domainLabel(domain: string) {
  return (
    domain
      .split(".")
      .at(-2)
      ?.replace(/-(?:careers?|jobs?|hr|india)(?:-.*)?$/, "")
      .replaceAll("rn", "m")
      .replaceAll("0", "o")
      .replaceAll("1", "l") ?? ""
  );
}

/**
 * Runs the deterministic fraud checks and returns weighted signals. Lines saying the company "never
 * charges" are removed before the fee check, so a genuine anti-fee disclaimer is not read as a fee demand.
 */
export function reviewRules(input: {
  text: string;
  fields: ReturnType<typeof extractOfferFields>;
  company?: Company;
  blacklistedDomains: string[];
  hrEmails: string[];
  edited: boolean;
  medianCtc?: number;
}) {
  const { text, fields, company, blacklistedDomains, hrEmails, edited, medianCtc } = input;
  const domains = fields.emails.map((email) => email.split("@")[1]);
  const verifiedDomains = company?.status === "VERIFIED" ? company.officialDomains : [];
  const fee = feePattern.test(text.replace(/^.*\bnever charges\b.*$/gim, "")) || upiPattern.test(text);
  const signals: Signal[] = [];
  const add = (code: string, severity: Signal["severity"], points: number, message: string) => {
    signals.push({ code, severity, points, message });
  };
  if (fee) add("FEE_DEMAND", "CRITICAL", 45, "The letter contains payment or recruitment fee language.");
  if (fee && company?.neverChargesFees)
    add("COMPANY_NEVER_CHARGES", "CRITICAL", 15, "The named employer says it never charges candidates.");
  if (domains.some((domain) => freeEmail.test(domain)))
    add("FREE_EMAIL_HR", "HIGH", 20, "A contact uses a free email provider.");
  // Lookalike: not an official domain, but within two edits of one after normalization.
  if (
    domains.some(
      (domain) =>
        !verifiedDomains.includes(domain) &&
        verifiedDomains.some((official) => {
          const label = domainLabel(official);
          const other = domainLabel(domain);
          return label.length >= 4 && other.length >= 3 && editDistance(label, other) <= 2;
        }),
    )
  )
    add(
      "LOOKALIKE_DOMAIN",
      "CRITICAL",
      25,
      "A contact domain resembles an official domain of the named employer.",
    );
  if (
    verifiedDomains.length &&
    domains.length &&
    !domains.some((domain) => verifiedDomains.includes(domain))
  ) {
    add(
      "DOMAIN_MISMATCH",
      "HIGH",
      10,
      "The contact email does not use an official domain of the named employer.",
    );
  }
  if (
    verifiedDomains.length &&
    fields.emails.some((email) => verifiedDomains.includes(email.split("@")[1]) && !hrEmails.includes(email))
  ) {
    add("HR_NOT_ON_ROSTER", "HIGH", 15, "A company-domain contact is not on the verified recruiter roster.");
  }
  if (blacklistedDomains.some((domain) => domains.includes(domain))) {
    add(
      "BLACKLISTED_IDENTIFIER",
      "CRITICAL",
      25,
      "The letter contains a domain flagged in the platform’s company records.",
    );
  }
  if (/\b(?:whatsapp|telegram)\b/i.test(text))
    add("MESSAGING_APP_CONTACT", "MEDIUM", 10, "The letter mentions contact through a messaging app.");
  if (/\b(?:within 24 hours|limited seats|immediately)\b/i.test(text))
    add("URGENCY", "MEDIUM", 8, "The letter uses language that pressures the recipient to act quickly.");
  if (!verifiedDomains.length)
    add("UNVERIFIED_COMPANY", "LOW", 5, "The named employer has no verified company record.");
  if (fields.ctc && fields.ctc > (medianCtc ? 3 * medianCtc : 10_000_000)) {
    add(
      "CTC_OUTLIER",
      "MEDIUM",
      10,
      "The stated compensation is unusually high for the available comparison.",
    );
  }
  if (
    fields.ctc &&
    fields.fixed !== null &&
    fields.variable !== null &&
    Math.abs(fields.ctc - fields.fixed - fields.variable) > fields.ctc * 0.02
  ) {
    add("CTC_INCONSISTENT", "MEDIUM", 10, "The fixed and variable components differ from the stated total.");
  }
  if (edited)
    add("PDF_EDITED", "MEDIUM", 10, "The PDF metadata or revision markers suggest it may have been edited.");
  return signals;
}

const severities = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

/**
 * Keeps one signal per code, orders by severity and sums points into a 0-100 score.
 * A letter is high risk at 60 points or with any CRITICAL signal, whatever the total.
 */
export function summarizeRisk(signals: Signal[]) {
  const byCode = new Map(signals.map((signal) => [signal.code, signal]));
  const sorted = [...byCode.values()].sort((a, b) => severities[a.severity] - severities[b.severity]);
  const score = Math.min(
    100,
    sorted.reduce((total, signal) => total + signal.points, 0),
  );
  return {
    signals: sorted,
    score,
    highRisk: score >= 60 || sorted.some(({ severity }) => severity === "CRITICAL"),
  };
}

/**
 * MinHash sketch of the letter's wording, used to detect reused scam templates. Contacts, links, the given
 * names and numbers become placeholders, so one template matches across companies and candidates.
 * Uses 5-word shingles and 64 seeded hashes; letters under 20 words return an empty sketch.
 */
export function templateSketch(text: string, names: string[] = []) {
  let normalized = text
    .toLowerCase()
    .replace(emailPattern, " contact ")
    .replace(/\bhttps?:\/\/\S+/g, " contact ");
  for (const name of names)
    if (name.trim()) normalized = normalized.replaceAll(name.toLowerCase(), " entity ");
  normalized = normalized.replace(/\d[\d,./-]*/g, " number ");
  const words = normalized.match(/[\p{L}]+/gu) ?? [];
  if (words.length < 20) return [];
  const shingles = new Set(words.slice(0, -4).map((_, i) => words.slice(i, i + 5).join(" ")));
  const hashes = Array.from(shingles, (shingle) =>
    createHash("sha256").update(shingle).digest().readUInt32LE(0),
  );
  return Array.from({ length: 64 }, (_, index) => {
    let min = 0x7fffffff;
    for (const hash of hashes) {
      let mixed = Math.imul(hash ^ Math.imul(index + 1, 0x9e3779b9), 0x85ebca6b);
      mixed = Math.imul(mixed ^ (mixed >>> 16), 0xc2b2ae35);
      min = Math.min(min, (mixed ^ (mixed >>> 13)) & 0x7fffffff);
    }
    return min;
  });
}

/** Estimated Jaccard similarity of two letters: the share of the 64 MinHash slots that agree. */
export function templateSimilarity(first: number[], second: number[]) {
  if (first.length !== 64 || second.length !== 64) return 0;
  return first.filter((value, index) => value === second[index]).length / 64;
}
