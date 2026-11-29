import type { Prisma, Visibility } from "@prisma/client";

export const consentScopes = ["EXISTENCE_ONLY", "SUMMARY", "FULL"] as const;
export const visibilityOptions = ["HIDDEN", ...consentScopes] as const;
export const visibilityLabels: Record<Visibility, string> = {
  HIDDEN: "Hidden",
  EXISTENCE_ONLY: "Existence only",
  SUMMARY: "Summary",
  FULL: "Full compensation",
};

type Grant = {
  scope: Visibility;
  offerIds: string[];
  expiresAt: Date;
  revokedAt: Date | null;
};

/** A grant counts only until it is revoked or its expiry time passes (expiry is exclusive). */
export function isActiveGrant(grant: Grant, now: Date) {
  return !grant.revokedAt && grant.expiresAt > now;
}

/**
 * Visibility a viewer gets for one offer: an active grant's scope if it covers the offer
 * (an empty offerIds list covers all offers), otherwise the candidate's default scope.
 */
export function scopeForOffer(
  defaultScope: Visibility,
  offerId: string,
  grant: Grant | undefined,
  now: Date,
) {
  if (grant && isActiveGrant(grant, now) && (!grant.offerIds.length || grant.offerIds.includes(offerId))) {
    return grant.scope;
  }
  return defaultScope;
}

/** Offers that count as live: verified offer from a verified company, either accepted or still open and unexpired. */
export function activeOfferFilter(now: Date): Prisma.OfferWhereInput {
  return {
    verificationStatus: "VERIFIED",
    company: { status: "VERIFIED" },
    OR: [{ offerStatus: "ACCEPTED" }, { offerStatus: "OFFERED", expiresAt: { gt: now } }],
  };
}

/** Picks the most permissive scope using the order HIDDEN < EXISTENCE_ONLY < SUMMARY < FULL. */
export function highestScope(scopes: Visibility[], fallback: Visibility) {
  return scopes.reduce(
    (highest, scope) =>
      visibilityOptions.indexOf(scope) > visibilityOptions.indexOf(highest) ? scope : highest,
    fallback,
  );
}
