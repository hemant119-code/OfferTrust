"use server";

import { type Visibility } from "@prisma/client";
import { z } from "zod";
import { requireUser } from "@/lib/access";
import { activeOfferFilter, consentScopes, highestScope, scopeForOffer } from "@/lib/consent";
import { isPrismaError, WRITE_CONFLICT } from "@/lib/prisma-errors";
import { serializableTransaction, trySerializable } from "@/lib/transactions";
import { allowRequest } from "@/lib/rate-limit";
import { verifiedRecruiter } from "@/lib/recruiter-access";
import { minute } from "@/lib/time";

export type LookupResult = {
  error?: string;
  candidateId?: string;
  blocked?: boolean;
  pending?: boolean;
  count?: number;
  rows?: {
    company: string;
    role: string;
    status: string;
    offerCode?: string;
    ctc?: number;
    fixed?: number;
    variable?: number;
  }[];
};

/**
 * Verified recruiter only, rate limited to 40 per minute. Returns a candidate's active offers filtered per offer
 * by the candidate's visibility setting and any live consent grant, and logs every lookup with the scope shown.
 */
export async function lookupCandidate(_state: LookupResult, form: FormData): Promise<LookupResult> {
  const user = await requireUser("HR");
  const query = z
    .union([z.email().max(254), z.string().regex(/^CAND-[A-Z0-9]{5,12}$/i)])
    .safeParse(String(form.get("candidate") ?? "").trim());
  if (!query.success) return { error: "Enter a candidate’s OfferTrust ID or email." };
  if (!user.companyId || !allowRequest(`candidate-lookup:${user.id}`, 40, minute)) {
    return { error: "Candidate lookup is unavailable. Try again in a minute." };
  }
  const companyId = user.companyId;
  const now = new Date();
  const result = await trySerializable(async (transaction) => {
    if (!(await verifiedRecruiter(transaction, user)))
      return { error: "Candidate lookup requires a verified recruiter account." };
    const candidate = await transaction.candidateProfile.findFirst({
      where: query.data.includes("@")
        ? {
            user: { role: "CANDIDATE", email: query.data.toLowerCase() },
          }
        : { candidateCode: query.data.toUpperCase(), user: { role: "CANDIDATE" } },
      select: { userId: true, offerVisibility: true, user: { select: { isBlacklisted: true } } },
    });
    if (!candidate) return { error: "No account matches that candidate ID or email." };
    const [grant, pending] = await Promise.all([
      transaction.consentGrant.findFirst({
        where: { candidateId: candidate.userId, companyId, revokedAt: null, expiresAt: { gt: now } },
        orderBy: { createdAt: "desc" },
      }),
      transaction.accessRequest.findFirst({
        where: { candidateId: candidate.userId, companyId, status: "PENDING" },
        select: { id: true },
      }),
    ]);
    const offers =
      candidate.offerVisibility !== "HIDDEN" || grant
        ? await transaction.offer.findMany({
            where: { candidateId: candidate.userId, ...activeOfferFilter(now) },
            orderBy: { createdAt: "desc" },
            select: {
              id: true,
              offerCode: true,
              role: true,
              offerStatus: true,
              ctc: true,
              fixed: true,
              variable: true,
              company: { select: { brandName: true } },
            },
          })
        : [];
    const scoped = offers.map((offer) => ({
      offer,
      scope: scopeForOffer(candidate.offerVisibility, offer.id, grant ?? undefined, now),
    }));
    const allowed = scoped.filter(({ scope }) => scope !== "HIDDEN");
    const generalScope = grant && !grant.offerIds.length ? grant.scope : candidate.offerVisibility;
    const scope: Visibility = highestScope(
      scoped.map((entry) => entry.scope),
      scoped.length ? "HIDDEN" : generalScope,
    );
    await transaction.dataAccessLog.create({
      data: { viewerId: user.id, companyId, candidateId: candidate.userId, scope },
    });
    return {
      candidateId: candidate.userId,
      blocked: candidate.user.isBlacklisted,
      pending: Boolean(pending),
      ...(scope !== "HIDDEN" ? { count: allowed.length } : {}),
      rows: allowed.flatMap(({ offer, scope }) => {
        if (scope !== "SUMMARY" && scope !== "FULL") return [];
        const row = { company: offer.company.brandName, role: offer.role, status: offer.offerStatus };
        return [
          scope === "FULL"
            ? {
                ...row,
                ctc: offer.ctc,
                fixed: offer.fixed,
                variable: offer.variable,
                ...(grant && scopeForOffer("HIDDEN", offer.id, grant, now) === "FULL"
                  ? { offerCode: offer.offerCode }
                  : {}),
              }
            : row,
        ];
      }),
    };
  });
  return result ?? { error: "The lookup collided with another change. Try again." };
}

type RequestState = { error?: string; created?: boolean };

/**
 * Verified recruiter only, rate limited to 15 per minute. Asks a candidate for consent with a scope and purpose;
 * at most one pending request per company and candidate is kept.
 */
export async function requestCandidateAccess(
  candidateId: string,
  _state: RequestState,
  form: FormData,
): Promise<RequestState> {
  const user = await requireUser("HR");
  const data = z
    .object({
      candidateId: z.cuid(),
      scope: z.enum(consentScopes),
      purpose: z.string().trim().min(5).max(200),
    })
    .safeParse({ candidateId, scope: form.get("scope"), purpose: form.get("purpose") });
  if (!data.success || !user.companyId)
    return { error: "Choose the scope and enter a purpose of at least five characters." };
  if (!allowRequest(`access-request:${user.id}`, 15, minute)) return { error: "Try again in a minute." };
  const companyId = user.companyId;
  try {
    const created = await serializableTransaction(async (transaction) => {
      if (!(await verifiedRecruiter(transaction, user))) return false;
      const candidate = await transaction.candidateProfile.findFirst({
        where: { userId: candidateId, user: { role: "CANDIDATE" } },
        select: { userId: true },
      });
      if (!candidate) return false;
      const pending = await transaction.accessRequest.findFirst({
        where: { candidateId, companyId, status: "PENDING" },
        select: { id: true },
      });
      if (!pending)
        await transaction.accessRequest.create({
          data: { ...data.data, companyId, recruiterId: user.id },
        });
      return true;
    });
    return created ? { created: true } : { error: "The request could not be created." };
  } catch (error) {
    if (isPrismaError(error, WRITE_CONFLICT)) return { error: "Try submitting the request again." };
    throw error;
  }
}
