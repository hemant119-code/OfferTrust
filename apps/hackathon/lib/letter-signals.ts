/** Pure checks run on an uploaded letter after its records are loaded. No database access, so unit tested. */
import type { CompanyStatus, OfferStatus, VerificationStatus } from "@prisma/client";
import { verifyOffer, type SignedFields } from "@/lib/crypto";
import { templateSimilarity, type Signal } from "@/lib/fraud-rules";

export type RecordStatus = "Verified" | "Tampered" | "Expired" | "Rejected" | "Unverified";

/** The platform record behind a printed OfferTrust ID, as loaded for the check. */
export type SignedRecord = SignedFields & {
  signature: string | null;
  verificationStatus: VerificationStatus;
  offerStatus: OfferStatus;
  company: { status: CompanyStatus; publicKey: string | null };
};

export type Uploader = { id: string; email: string };
export type StoredTemplate = {
  companyId: string;
  verificationStatus: VerificationStatus;
  documentSketch: number[];
};

/** About 85% of MinHash slots agreeing means near-identical wording. */
export const templateMatchThreshold = 0.85;

/** Status of a validly signed record as a verifier sees it right now. Rejection wins over expiry. */
export function signedRecordStatus(offer: SignedRecord, now = new Date()): RecordStatus {
  if (offer.verificationStatus === "REJECTED") return "Rejected";
  const expired = offer.offerStatus === "OFFERED" && offer.expiresAt <= now;
  if (expired || offer.verificationStatus === "EXPIRED") return "Expired";
  return offer.company.status === "VERIFIED" && offer.verificationStatus === "VERIFIED"
    ? "Verified"
    : "Unverified";
}

/**
 * Compares a printed OfferTrust ID with its signed record. A valid signature over this exact file gives the
 * record's status. A missing record, or a signed one whose digest or signature differs, is a critical signal.
 * An unsigned record (a candidate upload) is neither confirmed nor flagged here.
 */
export function checkSignedRecord(
  offerCode: string | undefined,
  offer: SignedRecord | null,
  digest: string,
): { record?: { code: string; status: RecordStatus }; signals: Signal[] } {
  if (!offerCode) return { signals: [] };
  const valid =
    offer?.signature &&
    offer.company.publicKey &&
    offer.documentSha256 === digest &&
    verifyOffer(offer, offer.signature, offer.company.publicKey);
  if (offer && valid)
    return { record: { code: offer.offerCode, status: signedRecordStatus(offer) }, signals: [] };
  if (offer && !offer.signature) return { signals: [] };
  return {
    record: { code: offerCode, status: offer ? "Tampered" : "Unverified" },
    signals: [
      {
        code: "SIGNATURE_MISMATCH",
        severity: "CRITICAL",
        points: 70,
        message: offer
          ? "The PDF digest or signature differs from the signed offer record."
          : "The printed OfferTrust ID has no signed platform record.",
      },
    ],
  };
}

/** Flags a signed ID or an identical file that belongs to someone other than the uploading candidate. */
export function ownershipSignals(
  owner: Uploader | undefined,
  offer: Pick<SignedRecord, "signature" | "candidateEmail"> | null,
  duplicates: { candidateId: string | null; candidateEmail: string }[],
): Signal[] {
  if (!owner) return [];
  const signals: Signal[] = [];
  if (offer?.signature && offer.candidateEmail !== owner.email) {
    signals.push({
      code: "OFFER_ID_OTHER_CANDIDATE",
      severity: "CRITICAL",
      points: 60,
      message: "This signed offer ID is assigned to a different candidate.",
    });
  }
  if (duplicates.some((other) => other.candidateId !== owner.id && other.candidateEmail !== owner.email)) {
    signals.push({
      code: "DUPLICATE_FILE",
      severity: "HIGH",
      points: 30,
      message: "This file is already associated with another candidate.",
    });
  }
  return signals;
}

/** Near-identical wording to a rejected letter, or the same template under a different employer. */
export function templateSignals(
  sketch: number[],
  templates: StoredTemplate[],
  company: { id: string } | undefined,
): Signal[] {
  const matches = templates.filter(
    (other) => templateSimilarity(sketch, other.documentSketch) >= templateMatchThreshold,
  );
  const signals: Signal[] = [];
  if (matches.some((other) => other.verificationStatus === "REJECTED")) {
    signals.push({
      code: "KNOWN_SCAM_TEMPLATE",
      severity: "CRITICAL",
      points: 55,
      message: "The wording closely resembles a letter previously rejected by its named company.",
    });
  }
  if (company && matches.some((other) => other.companyId !== company.id)) {
    signals.push({
      code: "TEMPLATE_REUSED_ACROSS_COMPANIES",
      severity: "CRITICAL",
      points: 50,
      message: "A nearly identical letter template appears under a different company name.",
    });
  }
  return signals;
}
