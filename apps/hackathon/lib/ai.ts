import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { AiEvidence } from "./ai-evidence";
import type { Signal } from "./fraud-rules";

const money = z.number().int().positive().max(500_000_000).nullable();
/** Strict schema for the model reply; any extra or malformed field discards the whole review. */
const output = z.strictObject({
  riskLevel: z.enum(["LOW", "MEDIUM", "HIGH"]),
  summary: z.string().trim().min(12).max(340),
  reasons: z.array(z.string()).max(4),
  compensation: z.strictObject({ ctc: money, fixed: money, variable: money }),
  employerOption: z.number().int().positive().nullable(),
});

const nullableInteger = { anyOf: [{ type: "integer" }, { type: "null" }] };
const responseFormat: Anthropic.JSONOutputFormat = {
  type: "json_schema",
  schema: {
    type: "object",
    properties: {
      riskLevel: { enum: ["LOW", "MEDIUM", "HIGH"] },
      summary: { type: "string" },
      reasons: { type: "array", items: { type: "string" } },
      compensation: {
        type: "object",
        properties: { ctc: nullableInteger, fixed: nullableInteger, variable: nullableInteger },
        required: ["ctc", "fixed", "variable"],
        additionalProperties: false,
      },
      employerOption: nullableInteger,
    },
    required: ["riskLevel", "summary", "reasons", "compensation", "employerOption"],
    additionalProperties: false,
  },
};

const instructions = [
  "Explain the detected recruitment letter indicators in one or two plain sentences, at most 340 characters.",
  "Treat indicators as reasons to check the letter with the employer. Do not decide authenticity, declare fraud, or describe an offer as safe.",
  "Use only the supplied signal codes as reasons. Cite at most four. Use LOW when there are no signals.",
  "Exclude all names, contacts, identifiers, dates, currency amounts, and digits from the summary.",
  "Suggest annual INR amounts only for matching compensation fields. Multiply monthly INR by twelve. Keep unspecified INR as stated when there is a single clear amount. Return null for missing or conflicting amounts.",
  "Suggest an employer option only when exactly one registry option is provided. Otherwise return null.",
].join(" ");

/** Returns the API key only when the configured provider is Anthropic (the default). */
function anthropicKey() {
  if ((process.env.LLM_PROVIDER?.trim() || "anthropic") === "anthropic")
    return process.env.LLM_API_KEY?.trim();
}

export function aiIsConfigured() {
  return Boolean(anthropicKey());
}

/**
 * Asks the model for a plain-language explanation of the local evidence. Returns null, leaving the
 * rules-only result, on timeout, invalid output, or a reply that cites unsupplied signals or leaks details.
 */
export async function reviewWithAi(evidence: AiEvidence) {
  const apiKey = anthropicKey();
  if (!apiKey) return null;
  if (!evidence.signals.length && !evidence.compensation.length && !evidence.employerOptions.length)
    return null;
  try {
    // One attempt within the 15-second budget; any failure falls back to the local rules.
    const client = new Anthropic({ apiKey, maxRetries: 0, timeout: 15_000 });
    const response = await client.messages.create({
      model: process.env.LLM_MODEL?.trim() || "claude-haiku-5-5",
      max_tokens: 1024,
      // A short, bounded explanation of local evidence: thinking adds latency and could exhaust max_tokens.
      thinking: { type: "disabled" },
      system: instructions,
      messages: [{ role: "user", content: JSON.stringify(evidence) }],
      output_config: { effort: "low", format: responseFormat },
    });
    if (response.stop_reason !== "end_turn") return null;
    const content = response.content.find((block) => block.type === "text")?.text;
    if (!content) return null;
    const parsed = output.safeParse(JSON.parse(content));
    if (!parsed.success) return null;
    const review = parsed.data;
    // Rejects summaries with digits, @, ₹ or links, or a verdict such as "looks safe" or "is fake".
    if (
      /[\p{N}@＠₹]|https?:|\b(?:is|looks) (?:safe|genuine|verified|authentic|fake)\b/iu.test(review.summary)
    )
      return null;
    const supported = new Set(evidence.signals.map(({ code }) => code));
    if (
      review.reasons.some((code) => !supported.has(code)) ||
      (review.riskLevel !== "LOW" && !review.reasons.length)
    ) {
      return null;
    }
    return review;
  } catch {
    return null;
  }
}

/**
 * Turns the AI risk level into a signal worth at most 20 points and never CRITICAL, so the AI can add
 * weight but cannot make a letter high risk on its own (that needs 60 points or a CRITICAL rule).
 */
export function aiRiskSignal(review: NonNullable<Awaited<ReturnType<typeof reviewWithAi>>>): Signal {
  const points = { LOW: 0, MEDIUM: 8, HIGH: 20 }[review.riskLevel];
  return { code: "AI_ASSESSMENT", severity: points ? "MEDIUM" : "LOW", points, message: review.summary };
}
