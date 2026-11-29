import { afterEach, describe, expect, it, vi } from "vitest";
import { buildAiEvidence, groundCompensation } from "../lib/ai-evidence";
import { aiRiskSignal, reviewWithAi } from "../lib/ai";
import type { Signal } from "../lib/fraud-rules";

vi.mock("server-only", () => ({}));

const fee: Signal = {
  code: "FEE_DEMAND",
  severity: "CRITICAL",
  points: 45,
  message: "A fictional private source should never leave the server.",
};

const structuredReview = {
  riskLevel: "HIGH",
  reasons: ["FEE_DEMAND"],
  summary:
    "The payment request warrants checking the employer through an independently sourced contact channel.",
  compensation: { ctc: null, fixed: 960_000, variable: null },
  employerOption: 1,
};

function anthropicResponse(review: unknown, stopReason = "end_turn") {
  return Response.json({
    stop_reason: stopReason,
    content: [{ type: "text", text: JSON.stringify(review) }],
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("AI document review", () => {
  it("sends only signal codes on public checks and only bounded evidence from private previews", () => {
    const evidence = buildAiEvidence({
      signals: [fee],
      privatePreview: {
        employerOptionCount: 1,
        text: [
          "Candidate: Avery Sample",
          "Address: 551 Example Avenue",
          "Contact: avery@candidate.test",
          "Base salary: INR 80,000 per month",
          "Variable pay: INR 12,000 contact 9876543210",
        ].join("\n"),
      },
    });
    expect(evidence).toEqual({
      signals: [{ code: "FEE_DEMAND", severity: "CRITICAL" }],
      employerOptions: [{ option: 1, evidence: "OFFICIAL_RECRUITER_DOMAIN" }],
      compensation: [{ field: "fixed", amountInr: 80_000, period: "monthly" }],
    });
    expect(buildAiEvidence({ signals: [fee] })).toEqual({
      signals: evidence.signals,
      compensation: [],
      employerOptions: [],
    });
  });

  it("fills missing compensation only when a related amount is present in local evidence", () => {
    const existing = { ctc: 1_300_000, fixed: null, variable: null };
    const hints = [{ field: "fixed", amountInr: 80_000, period: "monthly" }] as const;
    expect(
      groundCompensation(existing, { ctc: 2_000_000, fixed: 960_000, variable: 80_000 }, [...hints]),
    ).toEqual({
      fields: { ctc: 1_300_000, fixed: 960_000, variable: null },
      changed: ["fixed"],
    });
    expect(
      groundCompensation(existing, { ctc: null, fixed: 80_000, variable: null }, [...hints]).changed,
    ).toEqual([]);
  });

  it("uses structured Haiku 5.5 output and limits the score adjustment to advisory points", async () => {
    vi.stubEnv("LLM_PROVIDER", "anthropic");
    vi.stubEnv("LLM_API_KEY", "test-only");
    vi.stubEnv("LLM_MODEL", "");
    const transport = vi.fn<typeof fetch>().mockResolvedValue(anthropicResponse(structuredReview));
    vi.stubGlobal("fetch", transport);
    const evidence = buildAiEvidence({ signals: [fee] });
    const result = await reviewWithAi(evidence);
    expect(result).toEqual(structuredReview);
    expect(aiRiskSignal(result!)).toMatchObject({ severity: "MEDIUM", points: 20 });
    const [url, request] = transport.mock.calls[0];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(request?.signal).toBeInstanceOf(AbortSignal);
    const body = JSON.parse(request?.body as string);
    expect(body).toMatchObject({
      model: "claude-haiku-5-5",
      thinking: { type: "disabled" },
      output_config: { effort: "low", format: { type: "json_schema" } },
    });
    expect(JSON.parse(body.messages[0].content)).toEqual(evidence);
  });

  it("keeps the rule path available with no key, refusal, ungrounded reasons or a network failure", async () => {
    const evidence = buildAiEvidence({ signals: [fee] });
    const transport = vi
      .fn()
      .mockResolvedValueOnce(anthropicResponse(structuredReview, "refusal"))
      .mockResolvedValueOnce(anthropicResponse(structuredReview, "max_tokens"))
      .mockResolvedValueOnce(anthropicResponse({ ...structuredReview, reasons: ["MADE_UP_SIGNAL"] }))
      .mockRejectedValueOnce(new DOMException("Timed out", "TimeoutError"))
      .mockResolvedValueOnce(
        anthropicResponse({ ...structuredReview, summary: "Contact someone at avery@candidate.test." }),
      );
    vi.stubGlobal("fetch", transport);
    vi.stubEnv("LLM_PROVIDER", "anthropic");
    vi.stubEnv("LLM_API_KEY", "");
    await expect(reviewWithAi(evidence)).resolves.toBeNull();
    expect(transport).not.toHaveBeenCalled();
    vi.stubEnv("LLM_API_KEY", "test-only");
    for (let index = 0; index < 5; index++) await expect(reviewWithAi(evidence)).resolves.toBeNull();
  });
});
