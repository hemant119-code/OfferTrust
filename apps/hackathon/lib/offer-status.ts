import type { OfferStatus, VerificationStatus } from "@prisma/client";

type OfferState = { offerStatus: OfferStatus; verificationStatus: VerificationStatus; expiresAt: Date };

/** Verification status as shown to users: an open (OFFERED) offer past its expiry reads as EXPIRED; REJECTED always wins. */
export function effectiveVerification(offer: OfferState, now = new Date()): VerificationStatus {
  if (offer.verificationStatus === "REJECTED") return "REJECTED";
  return offer.offerStatus === "OFFERED" && offer.expiresAt <= now ? "EXPIRED" : offer.verificationStatus;
}

type CandidateTransition = "ACCEPTED" | "DECLINED" | "JOINED" | "WITHDRAWN";

/**
 * Status changes a candidate may make. Accepting and joining require a verified offer;
 * declining an open, unexpired offer or withdrawing an accepted one does not.
 */
export function candidateTransitions(offer: OfferState, now = new Date()): CandidateTransition[] {
  const verification = effectiveVerification(offer, now);
  if (offer.offerStatus === "OFFERED" && verification !== "EXPIRED") {
    return verification === "VERIFIED" ? ["ACCEPTED", "DECLINED"] : ["DECLINED"];
  }
  if (offer.offerStatus === "ACCEPTED") {
    return verification === "VERIFIED" ? ["JOINED", "WITHDRAWN"] : ["WITHDRAWN"];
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
