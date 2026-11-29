import type { CompanyStatus, OfferStatus, VerificationStatus } from "@prisma/client";

type OfferState = { offerStatus: OfferStatus; verificationStatus: VerificationStatus; expiresAt: Date };
/** Offer state plus the issuer's CURRENT status, read at decision time rather than stored on the offer. */
type CandidateOfferState = OfferState & { company: { status: CompanyStatus } };

/** Verification status as shown to users: an open (OFFERED) offer past its expiry reads as EXPIRED; REJECTED always wins. */
export function effectiveVerification(offer: OfferState, now = new Date()): VerificationStatus {
  if (offer.verificationStatus === "REJECTED") return "REJECTED";
  return offer.offerStatus === "OFFERED" && offer.expiresAt <= now ? "EXPIRED" : offer.verificationStatus;
}

export type CandidateTransition = "ACCEPTED" | "DECLINED" | "JOINED" | "WITHDRAWN";

/**
 * The single trust rule shared by public verification and candidate actions: the offer is verified AND its
 * employer is still VERIFIED now. A company blacklisted after issuing an offer fails this check.
 */
export function employerTrusted(offer: CandidateOfferState, now = new Date()) {
  return effectiveVerification(offer, now) === "VERIFIED" && offer.company.status === "VERIFIED";
}

/**
 * Status changes a candidate may make. Accepting and joining require a trusted offer (see employerTrusted);
 * declining an open, unexpired offer or withdrawing an accepted one is always allowed, so a candidate can
 * still walk away from a blacklisted employer.
 */
export function candidateTransitions(offer: CandidateOfferState, now = new Date()): CandidateTransition[] {
  const verification = effectiveVerification(offer, now);
  const trusted = employerTrusted(offer, now);
  if (offer.offerStatus === "OFFERED" && verification !== "EXPIRED") {
    return trusted ? ["ACCEPTED", "DECLINED"] : ["DECLINED"];
  }
  if (offer.offerStatus === "ACCEPTED") {
    return trusted ? ["JOINED", "WITHDRAWN"] : ["WITHDRAWN"];
  }
  return [];
}

export function canWithdrawCompanyOffer(status: OfferStatus) {
  return status === "OFFERED" || status === "ACCEPTED";
}

export const statusLabels: Record<OfferStatus | VerificationStatus, string> = {
  VERIFIED: "Verified",
  PENDING_VERIFICATION: "Pending verification",
  REJECTED: "Rejected",
  EXPIRED: "Expired",
  OFFERED: "Offered",
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  WITHDRAWN: "Withdrawn",
  JOINED: "Joined",
};
