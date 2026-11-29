import { describe, expect, it } from "vitest";
import { candidateTransitions, effectiveVerification, employerTrusted } from "../lib/offer-status";
import { checkLedger, genesisHash, ledgerHash } from "../lib/audit-ledger";

describe("offer lifecycle", () => {
  const now = new Date("2026-11-29");
  const offer = {
    offerStatus: "OFFERED",
    verificationStatus: "VERIFIED",
    expiresAt: new Date("2026-12-01"),
    company: { status: "VERIFIED" },
  } as const;
  it("blocks accepting and joining once the employer is blacklisted, but still allows leaving", () => {
    const blacklisted = { ...offer, company: { status: "BLACKLISTED" } } as const;
    expect(candidateTransitions(blacklisted, now)).toEqual(["DECLINED"]);
    expect(candidateTransitions({ ...blacklisted, offerStatus: "ACCEPTED" }, now)).toEqual(["WITHDRAWN"]);
    expect(employerTrusted(blacklisted, now)).toBe(false);
    expect(employerTrusted(offer, now)).toBe(true);
  });
  it("enforces ordered candidate transitions and terminal states", () => {
    expect(candidateTransitions(offer, now)).toEqual(["ACCEPTED", "DECLINED"]);
    expect(candidateTransitions({ ...offer, offerStatus: "ACCEPTED" }, now)).toEqual(["JOINED", "WITHDRAWN"]);
    expect(candidateTransitions({ ...offer, offerStatus: "WITHDRAWN" }, now)).toEqual([]);
    expect(candidateTransitions({ ...offer, verificationStatus: "REJECTED" }, now)).not.toContain("ACCEPTED");
    expect(candidateTransitions(offer, new Date("2026-12-02"))).toEqual([]);
    expect(effectiveVerification({ ...offer, verificationStatus: "REJECTED" }, new Date("2026-12-02"))).toBe(
      "REJECTED",
    );
  });
});

describe("audit ledger", () => {
  it("validates canonical metadata and detects edited history or a missing tail", () => {
    const entry = {
      sequence: 1,
      actorId: "candidate",
      entityType: "OFFER",
      entityId: "offer",
      action: "STATUS_CHANGED",
      metadata: { from: "OFFERED", to: "ACCEPTED" },
      at: new Date("2026-11-29"),
    };
    const hash = ledgerHash(genesisHash, entry);
    const stored = { ...entry, metadata: { to: "ACCEPTED", from: "OFFERED" }, prevHash: genesisHash, hash };
    expect(checkLedger([stored], { sequence: 1, hash })).toMatchObject({ valid: true, checked: 1 });
    expect(
      checkLedger([{ ...stored, metadata: { to: "DECLINED", from: "OFFERED" } }], { sequence: 1, hash }),
    ).toMatchObject({ valid: false, firstBroken: 1 });
    expect(checkLedger([], { sequence: 1, hash })).toMatchObject({ valid: false, firstBroken: 1 });
  });
});
