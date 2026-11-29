import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decryptBytes,
  encryptBytes,
  makeCompanyKeys,
  signOffer,
  verifyOffer,
  type SignedFields,
} from "../lib/crypto";

afterEach(() => vi.unstubAllEnvs());

describe("offer cryptography", () => {
  it("rejects edits to compensation and the signed document hash", () => {
    vi.stubEnv("DOCUMENT_ENCRYPTION_KEY", "ab".repeat(32));
    const registrationId = "U12345MH2020PTC000001";
    const keys = makeCompanyKeys(registrationId);
    const offer: SignedFields = {
      offerCode: "OT-2026-ACME23",
      companyId: "company",
      issuedById: "recruiter",
      candidateEmail: "ravi@student.test",
      candidateName: "Ravi Shah",
      role: "Engineer",
      location: "Pune",
      ctc: 100,
      fixed: 80,
      variable: 20,
      joiningBonus: 0,
      currency: "INR",
      joiningDate: new Date(),
      expiresAt: new Date(),
      createdAt: new Date(),
      documentSha256: "original",
    };
    const signature = signOffer(offer, { ...keys, registrationId });
    expect(verifyOffer(offer, signature, keys.publicKey)).toBe(true);
    expect(verifyOffer({ ...offer, ctc: 500 }, signature, keys.publicKey)).toBe(false);
    expect(verifyOffer({ ...offer, documentSha256: "modified" }, signature, keys.publicKey)).toBe(false);
  });

  it("authenticates ciphertext against its intended offer", () => {
    vi.stubEnv("DOCUMENT_ENCRYPTION_KEY", "ab".repeat(32));
    const data = encryptBytes(Buffer.from("offer contents"), "offer:original");
    expect(decryptBytes(data, "offer:original").toString()).toBe("offer contents");
    expect(() => decryptBytes(data, "offer:different")).toThrow();
    data[14] ^= 1;
    expect(() => decryptBytes(data, "offer:original")).toThrow();
  });
});
