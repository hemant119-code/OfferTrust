"use server";

import { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/access";
import { appendAudit } from "@/lib/audit-ledger";
import { db } from "@/lib/db";
import { offerCodePattern } from "@/lib/crypto";
import { candidateTransitions } from "@/lib/offer-status";

/**
 * Candidate only, for their own offer. Applies a transition allowed by candidateTransitions in a serializable
 * transaction, guarded on the current status, and flags when another offer is already ACCEPTED.
 */
export async function changeCandidateStatus(code: string, next: string) {
  const user = await requireUser("CANDIDATE");
  const parsed = z
    .object({
      code: z.string().regex(offerCodePattern),
      next: z.enum(["ACCEPTED", "DECLINED", "JOINED", "WITHDRAWN"]),
    })
    .safeParse({ code, next });
  if (!parsed.success) redirect("/candidate");
  const path = `/candidate/${code}`;
  try {
    const result = await db.$transaction(
      async (transaction) => {
        const offer = await transaction.offer.findFirst({
          where: { offerCode: code, candidateId: user.id },
          select: { id: true, offerStatus: true, verificationStatus: true, expiresAt: true },
        });
        if (!offer || !candidateTransitions(offer).includes(parsed.data.next)) return "error";
        const another =
          parsed.data.next === "ACCEPTED" &&
          (await transaction.offer.findFirst({
            where: { candidateId: user.id, offerStatus: "ACCEPTED", id: { not: offer.id } },
            select: { id: true },
          }));
        const changed = await transaction.offer.updateMany({
          where: { id: offer.id, candidateId: user.id, offerStatus: offer.offerStatus },
          data: {
            offerStatus: parsed.data.next,
            ...(parsed.data.next === "WITHDRAWN" ? { withdrawnBy: "CANDIDATE" } : {}),
          },
        });
        if (!changed.count) return "error";
        await appendAudit(transaction, {
          actorId: user.id,
          entityType: "OFFER",
          entityId: offer.id,
          action: "STATUS_CHANGED",
          metadata: { from: offer.offerStatus, to: parsed.data.next, by: "CANDIDATE" },
        });
        return another ? "multiple" : "updated";
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    redirect(`${path}?${result}=1`);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034")
      redirect(`${path}?error=1`);
    throw error;
  }
}
