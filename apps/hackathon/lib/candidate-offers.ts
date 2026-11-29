import type { Prisma } from "@prisma/client";
import { appendAudit } from "@/lib/audit-ledger";
import { candidateTransitions, type CandidateTransition } from "@/lib/offer-status";

/**
 * Applies a candidate's status change to their own offer, inside the caller's serializable transaction.
 * The offer and its employer's CURRENT status are read here, so a blacklisting that lands after the page
 * loaded still blocks accepting or joining, while declining and withdrawing stay available.
 * The write is guarded on the status just read, and exactly one audit event is appended with it.
 *
 * Returns "error" when the change is not allowed (or lost a race), "multiple" when the candidate now holds
 * more than one accepted offer, and "updated" otherwise.
 */
export async function applyCandidateTransition(
  transaction: Prisma.TransactionClient,
  input: { candidateId: string; offerCode: string; next: CandidateTransition },
) {
  const { candidateId, offerCode, next } = input;
  const offer = await transaction.offer.findFirst({
    where: { offerCode, candidateId },
    select: {
      id: true,
      offerStatus: true,
      verificationStatus: true,
      expiresAt: true,
      company: { select: { status: true } },
    },
  });
  if (!offer || !candidateTransitions(offer).includes(next)) return "error";
  const another =
    next === "ACCEPTED" &&
    (await transaction.offer.findFirst({
      where: { candidateId, offerStatus: "ACCEPTED", id: { not: offer.id } },
      select: { id: true },
    }));
  const changed = await transaction.offer.updateMany({
    where: { id: offer.id, candidateId, offerStatus: offer.offerStatus },
    data: { offerStatus: next, ...(next === "WITHDRAWN" ? { withdrawnBy: "CANDIDATE" } : {}) },
  });
  if (!changed.count) return "error";
  await appendAudit(transaction, {
    actorId: candidateId,
    entityType: "OFFER",
    entityId: offer.id,
    action: "STATUS_CHANGED",
    metadata: { from: offer.offerStatus, to: next, by: "CANDIDATE" },
  });
  return another ? "multiple" : "updated";
}
