import { describe, expect, it } from "vitest";
import { scopeForOffer } from "../lib/consent";

describe("candidate consent", () => {
  const now = new Date("2026-11-29");
  const grant = {
    scope: "FULL",
    offerIds: ["selected"],
    expiresAt: new Date("2026-12-06"),
    revokedAt: null,
  } as const;
  it("limits a full grant to the selected offers and falls back to the default", () => {
    const selected = { ...grant, offerIds: [...grant.offerIds] };
    expect(scopeForOffer("EXISTENCE_ONLY", "selected", selected, now)).toBe("FULL");
    expect(scopeForOffer("EXISTENCE_ONLY", "other", selected, now)).toBe("EXISTENCE_ONLY");
    expect(scopeForOffer("HIDDEN", "other", selected, now)).toBe("HIDDEN");
    expect(scopeForOffer("HIDDEN", "other", { ...selected, offerIds: [] }, now)).toBe("FULL");
  });

  it("withholds compensation after revocation and at the exact expiry", () => {
    const selected = { ...grant, offerIds: [...grant.offerIds] };
    expect(scopeForOffer("EXISTENCE_ONLY", "selected", { ...selected, revokedAt: now }, now)).toBe(
      "EXISTENCE_ONLY",
    );
    expect(scopeForOffer("HIDDEN", "selected", selected, selected.expiresAt)).toBe("HIDDEN");
  });
});
