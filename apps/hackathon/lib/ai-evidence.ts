import type { Signal } from "./fraud-rules";

export const compensationFields = ["ctc", "fixed", "variable"] as const;
type CompensationField = (typeof compensationFields)[number];
type Compensation = Record<CompensationField, number | null>;

const labels = /\b(?<ctc>ctc|cost to company|total compensation|(?:total|annual) (?:pay )?package)\b|\b(?<fixed>fixed(?: pay| salary| compensation| component)?|base (?:pay|salary|compensation)|guaranteed(?: base)? pay)\b|\b(?<variable>variable(?: pay| salary| compensation| component)?|performance bonus|incentive pay)\b/gi;
const privateLine = /[＠@]|https?:|\b(?:candidate|address|postal|aadhar|aadhaar|passport|pan|bank|account|ifsc|upi|phone|mobile|contact|registration|deposit|fee)\b/i;
const amounts = /(?:₹|\bINR\b|\bRs\.?)\s*(\d{1,9}(?:,\d{2,3})*(?:\.\d{1,2})?)(?![\d.,])\s*(LPA\b|lakhs?\b|lacs?\b|crores?\b)?|\b(\d{1,9}(?:,\d{2,3})*(?:\.\d{1,2})?)\s*(LPA|lakhs?|lacs?|crores?)\b/gi;
const monthly = /\b(?:monthly|per month|a month|each month)\b|\/\s*month\b/i;

/** A fixed-shape payload keeps all names, identifiers, and free-form document text local. */
export function buildAiEvidence(input: {
  signals: Signal[];
  privatePreview?: { text: string; employerOptionCount: number };
}) {
  const compensation = [];
  if (input.privatePreview) {
    for (const line of input.privatePreview.text.split("\n")) {
      if (compensation.length >= 12) break;
      if (privateLine.test(line) || line.length > 320) continue;
      const matches = [...line.matchAll(labels)];
      for (const [index, label] of matches.entries()) {
        const field = compensationFields.find((key) => label.groups?.[key]);
        if (!field) continue;
        const segment = line.slice(label.index, matches[index + 1]?.index);
        for (const match of segment.matchAll(amounts)) {
          const scale = (match[2] ?? match[4] ?? "").toLowerCase();
          const factor = scale.startsWith("crore") ? 10_000_000 : scale ? 100_000 : 1;
          const amountInr = Math.round(Number((match[1] ?? match[3]).replaceAll(",", "")) * factor);
          const period = scale === "lpa" ? "annual" : monthly.test(segment) ? "monthly" : "unspecified";
          if (amountInr > 0 && amountInr <= 500_000_000) compensation.push({ field, amountInr, period });
          if (compensation.length >= 12) break;
        }
        if (compensation.length >= 12) break;
      }
    }
  }
  return {
    signals: input.signals.map(({ code, severity }) => ({ code, severity })),
    compensation,
    employerOptions: Array.from({ length: input.privatePreview?.employerOptionCount ?? 0 }, (_, index) => ({
      option: index + 1, evidence: "OFFICIAL_RECRUITER_DOMAIN",
    })),
  };
}

export type AiEvidence = ReturnType<typeof buildAiEvidence>;

export function groundCompensation(
  existing: Compensation, suggested: Compensation, evidence: AiEvidence["compensation"],
) {
  const fields = { ...existing };
  const changed: CompensationField[] = [];
  for (const field of compensationFields) {
    const value = suggested[field];
    if (fields[field] !== null || value === null) continue;
    if (evidence.some((hint) => hint.field === field && hint.amountInr * (hint.period === "monthly" ? 12 : 1) === value)) {
      fields[field] = value;
      changed.push(field);
    }
  }
  return { fields, changed };
}
