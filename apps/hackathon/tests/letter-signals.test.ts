import { afterEach, describe, expect, it, vi } from "vitest";
import { makeCompanyKeys, signOffer, type SignedFields } from "../lib/crypto";
import { templateSketch } from "../lib/fraud-rules";
import {
  checkSignedRecord,
  ownershipSignals,
  signedRecordStatus,
  templateSignals,
  type SignedRecord,
} from "../lib/letter-signals";

afterEach(() => vi.unstubAllEnvs());

const day = 86_400_000;
const now = new Date("2026-11-29T00:00:00Z");

function signedRecord(overrides: Partial<SignedRecord> = {}): SignedRecord {
  vi.stubEnv("DOCUMENT_ENCRYPTION_KEY", "ab".repeat(32));
  const registrationId = "U12345MH2020PTC000001";
  const keys = makeCompanyKeys(registrationId);
  const fields: SignedFields = {
    offerCode: "OT-2026-ACME23",
    companyId: "acme",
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
    joiningDate: new Date(now.getTime() + 60 * day),
    expiresAt: new Date(now.getTime() + 30 * day),
    createdAt: now,
    documentSha256: "digest",
  };
  return {
    ...fields,
    signature: signOffer(fields, { ...keys, registrationId }),
    verificationStatus: "VERIFIED",
    offerStatus: "OFFERED",
    company: { status: "VERIFIED", publicKey: keys.publicKey },
    ...overrides,
  };
}

describe("signed record check", () => {
  it("confirms an untouched signed file and reports its live status", () => {
    const result = checkSignedRecord("OT-2026-ACME23", signedRecord(), "digest");
    expect(result).toEqual({ record: { code: "OT-2026-ACME23", status: "Verified" }, signals: [] });
  });

  it("marks a different file under a real ID as tampered and an unknown ID as unverified", () => {
    const tampered = checkSignedRecord("OT-2026-ACME23", signedRecord(), "other-digest");
    expect(tampered.record?.status).toBe("Tampered");
    expect(tampered.signals.map(({ code }) => code)).toEqual(["SIGNATURE_MISMATCH"]);
    const unknown = checkSignedRecord("OT-2026-NOPE00", null, "digest");
    expect(unknown.record?.status).toBe("Unverified");
    expect(unknown.signals[0].severity).toBe("CRITICAL");
  });

  it("neither confirms nor flags an unsigned candidate upload, and ignores letters with no ID", () => {
    expect(checkSignedRecord("OT-2026-UPLD01", signedRecord({ signature: null }), "x")).toEqual({
      signals: [],
    });
    expect(checkSignedRecord(undefined, signedRecord(), "digest")).toEqual({ signals: [] });
  });

  it("lets rejection win over expiry, and expiry over verification", () => {
    const expired = signedRecord({ expiresAt: new Date(now.getTime() - day) });
    expect(signedRecordStatus(expired, now)).toBe("Expired");
    expect(signedRecordStatus({ ...expired, verificationStatus: "REJECTED" }, now)).toBe("Rejected");
    expect(signedRecordStatus({ ...expired, offerStatus: "ACCEPTED" }, now)).toBe("Verified");
    const unverifiedCompany = signedRecord({ company: { status: "PENDING", publicKey: null } });
    expect(signedRecordStatus(unverifiedCompany, now)).toBe("Unverified");
  });
});

describe("ownership and template signals", () => {
  const owner = { id: "ananya", email: "ananya@student.test" };

  it("flags another candidate's signed ID or file, but not the owner's own", () => {
    const other = { signature: "sig", candidateEmail: "ravi@student.test" };
    const codes = ownershipSignals(owner, other, [
      { candidateId: "ravi", candidateEmail: "ravi@student.test" },
    ]).map(({ code }) => code);
    expect(codes).toEqual(["OFFER_ID_OTHER_CANDIDATE", "DUPLICATE_FILE"]);
    const mine = { signature: "sig", candidateEmail: owner.email };
    expect(ownershipSignals(owner, mine, [{ candidateId: owner.id, candidateEmail: owner.email }])).toEqual(
      [],
    );
    expect(ownershipSignals(undefined, other, [])).toEqual([]);
  });

  it("matches a rejected template and the same template under another employer", () => {
    const letter =
      "We are pleased to offer you the role of graduate engineer at our office. To confirm your seat you " +
      "must pay the refundable training fee within 24 hours using the payment link shared by our team.";
    const sketch = templateSketch(letter, ["Acme"]);
    const rejected = { companyId: "globex", verificationStatus: "REJECTED" as const, documentSketch: sketch };
    const codes = templateSignals(sketch, [rejected], { id: "acme" }).map(({ code }) => code);
    expect(codes).toEqual(["KNOWN_SCAM_TEMPLATE", "TEMPLATE_REUSED_ACROSS_COMPANIES"]);
    const unrelated = templateSketch(
      "A completely different letter about an internship in Chennai with a stipend.",
    );
    expect(templateSignals(unrelated, [rejected], { id: "acme" })).toEqual([]);
  });
});
