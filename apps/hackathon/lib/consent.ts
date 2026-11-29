import type { Prisma, Visibility } from "@prisma/client";

export const consentScopes = ["EXISTENCE_ONLY", "SUMMARY", "FULL"] as const;
export const visibilityOptions = ["HIDDEN", ...consentScopes] as const;
export const visibilityLabels: Record<Visibility, string> = {
  HIDDEN: "Hidden", EXISTENCE_ONLY: "Existence only", SUMMARY: "Summary", FULL: "Full compensation",
};

type Grant = {
  scope: Visibility; offerIds: string[]; expiresAt: Date; revokedAt: Date | null;
};

export function isActiveGrant(grant: Grant, now: Date) {
  return !grant.revokedAt && grant.expiresAt > now;
}

export function scopeForOffer(defaultScope: Visibility, offerId: string, grant: Grant | undefined, now: Date) {
  if (grant && isActiveGrant(grant, now) && (!grant.offerIds.length || grant.offerIds.includes(offerId))) {
    return grant.scope;
  }
  return defaultScope;
}

export function activeOfferFilter(now: Date): Prisma.OfferWhereInput {
  return {
    verificationStatus: "VERIFIED", company: { status: "VERIFIED" },
    OR: [{ offerStatus: "ACCEPTED" }, { offerStatus: "OFFERED", expiresAt: { gt: now } }],
  };
}

export function highestScope(scopes: Visibility[], fallback: Visibility) {
  return scopes.reduce((highest, scope) => visibilityOptions.indexOf(scope) > visibilityOptions.indexOf(highest) ? scope : highest, fallback);
}
