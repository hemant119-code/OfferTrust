"use server";

import { Prisma, type Visibility } from "@prisma/client";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/access";
import { appendAudit } from "@/lib/audit-ledger";
import { activeOfferFilter, consentScopes, visibilityOptions } from "@/lib/consent";
import { db } from "@/lib/db";
import { isPrismaError, RECORD_NOT_FOUND, WRITE_CONFLICT } from "@/lib/prisma-errors";
import { serializableTransaction, trySerializable } from "@/lib/transactions";

import { day } from "@/lib/time";

const path = "/candidate/privacy";
const grantOptions = z.object({
  days: z.coerce.number().int().min(1).max(30),
  offerIds: z
    .array(z.cuid())
    .max(100)
    .transform((ids) => [...new Set(ids)]),
});

/**
 * Creates a time-limited consent grant for a verified company, optionally scoped to the candidate's own active
 * offers. Any live grant to the same company is revoked first, and the audit event is written in the same transaction.
 */
async function grantAccess(
  transaction: Prisma.TransactionClient,
  input: {
    candidateId: string;
    companyId: string;
    scope: Visibility;
    purpose: string;
    days: number;
    offerIds: string[];
  },
) {
  const { days, ...data } = input;
  const now = new Date();
  const company = await transaction.company.findFirst({
    where: { id: data.companyId, status: "VERIFIED" },
    select: { id: true },
  });
  if (!company) return false;
  if (data.offerIds.length) {
    const count = await transaction.offer.count({
      where: { id: { in: data.offerIds }, candidateId: data.candidateId, ...activeOfferFilter(now) },
    });
    if (count !== data.offerIds.length) return false;
  }
  await transaction.consentGrant.updateMany({
    where: {
      candidateId: data.candidateId,
      companyId: data.companyId,
      revokedAt: null,
      expiresAt: { gt: now },
    },
    data: { revokedAt: now },
  });
  const grant = await transaction.consentGrant.create({
    data: { ...data, expiresAt: new Date(now.getTime() + days * day) },
    select: { id: true },
  });
  await appendAudit(transaction, {
    actorId: data.candidateId,
    entityType: "CONSENT_GRANT",
    entityId: grant.id,
    action: "ACCESS_GRANTED",
    metadata: { companyId: data.companyId, scope: data.scope, offerCount: String(data.offerIds.length) },
  });
  return true;
}

export async function saveVisibility(form: FormData) {
  const user = await requireUser("CANDIDATE");
  const settings = z
    .object({
      visibility: z.enum(visibilityOptions),
      placement: z.literal("on").optional().transform(Boolean),
      insights: z.literal("on").optional().transform(Boolean),
    })
    .safeParse({
      visibility: form.get("visibility"),
      placement: form.get("placement") ?? undefined,
      insights: form.get("insights") ?? undefined,
    });
  if (!settings.success) redirect(`${path}?error=1`);
  await db.candidateProfile.updateMany({
    where: { userId: user.id },
    data: {
      offerVisibility: settings.data.visibility,
      shareWithPlacementCell: settings.data.placement,
      contributeToInsights: settings.data.insights,
    },
  });
  redirect(`${path}?saved=1`);
}

/**
 * Candidate only. Approves or denies a recruiter's pending access request. Approval issues a consent grant
 * in the same serializable transaction, and a request for HIDDEN scope cannot be approved.
 */
export async function decideAccessRequest(id: string, decision: "APPROVED" | "DENIED", form: FormData) {
  const user = await requireUser("CANDIDATE");
  const input = z
    .object({ id: z.cuid(), decision: z.enum(["APPROVED", "DENIED"]) })
    .safeParse({ id, decision });
  const options = grantOptions.safeParse({ days: form.get("days"), offerIds: form.getAll("offerIds") });
  if (!input.success || (decision === "APPROVED" && !options.success)) redirect(`${path}?error=1`);
  try {
    const updated = await serializableTransaction(async (transaction) => {
      const request = await transaction.accessRequest.findFirst({
        where: { id, candidateId: user.id, status: "PENDING" },
        select: { scope: true, purpose: true, companyId: true },
      });
      if (!request) return false;
      if (decision === "APPROVED") {
        if (!options.success || request.scope === "HIDDEN") return false;
        if (!(await grantAccess(transaction, { candidateId: user.id, ...request, ...options.data })))
          return false;
      }
      await transaction.accessRequest.update({
        where: { id, candidateId: user.id, status: "PENDING" },
        data: { status: decision, decidedAt: new Date() },
      });
      return true;
    });
    if (!updated) redirect(`${path}?error=1`);
  } catch (error) {
    if (isPrismaError(error, RECORD_NOT_FOUND, WRITE_CONFLICT)) redirect(`${path}?error=1`);
    throw error;
  }
  redirect(`${path}?saved=1`);
}

/** Candidate only. Grants a verified company access without a prior request, for 1 to 30 days. */
export async function createConsentGrant(form: FormData) {
  const user = await requireUser("CANDIDATE");
  const parsed = grantOptions
    .extend({
      companyId: z.cuid(),
      scope: z.enum(consentScopes),
      purpose: z.string().trim().min(5).max(200),
    })
    .safeParse({ ...Object.fromEntries(form), offerIds: form.getAll("offerIds") });
  if (!parsed.success) redirect(`${path}?error=1`);
  try {
    const granted = await serializableTransaction((transaction) =>
      grantAccess(transaction, { candidateId: user.id, ...parsed.data }),
    );
    if (!granted) redirect(`${path}?error=1`);
  } catch (error) {
    if (isPrismaError(error, WRITE_CONFLICT)) redirect(`${path}?error=1`);
    throw error;
  }
  redirect(`${path}?saved=1`);
}

/** Candidate only. Revokes one of their own unrevoked grants and records the revocation in the audit ledger. */
export async function revokeConsentGrant(id: string) {
  const user = await requireUser("CANDIDATE");
  if (!z.cuid().safeParse(id).success) redirect(`${path}?error=1`);
  // A conflict that survives the retries becomes the normal error state instead of an unhandled error.
  const revoked = await trySerializable(async (transaction) => {
    const changed = await transaction.consentGrant.updateMany({
      where: { id, candidateId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!changed.count) return false;
    await appendAudit(transaction, {
      actorId: user.id,
      entityType: "CONSENT_GRANT",
      entityId: id,
      action: "ACCESS_REVOKED",
    });
    return true;
  });
  redirect(`${path}?${revoked ? "saved" : "error"}=1`);
}
