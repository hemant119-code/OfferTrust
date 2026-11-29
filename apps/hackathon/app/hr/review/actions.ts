"use server";

import { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/access";
import { db } from "@/lib/db";
import { appendAudit } from "@/lib/audit-ledger";
import { fileReport } from "@/lib/investigations";

/**
 * Verified recruiter of the named company. Confirms or denies a candidate-uploaded letter that is still open;
 * a denial needs a note, marks the offer REJECTED and files a forged-letter report on the document hash.
 */
export async function reviewLetter(offerId: string, decision: "CONFIRMED" | "DENIED", form: FormData) {
  const recruiter = await requireUser("HR");
  const parsed = z
    .object({
      offerId: z.cuid(),
      decision: z.enum(["CONFIRMED", "DENIED"]),
      note: z.string().trim().max(500),
    })
    .safeParse({ offerId, decision, note: form.get("note") ?? "" });
  if (!parsed.success || !recruiter.companyId || (decision === "DENIED" && !parsed.data.note)) {
    redirect("/hr/review?error=1");
  }
  const companyId = recruiter.companyId;
  try {
    const reviewed = await db.$transaction(
      async (transaction) => {
        const issuer = await transaction.user.findFirst({
          where: {
            id: recruiter.id,
            role: "HR",
            isBlacklisted: false,
            companyId,
            company: { status: "VERIFIED", officialDomains: { has: recruiter.email.split("@")[1] } },
          },
          select: { id: true },
        });
        if (!issuer) return false;
        const changed = await transaction.verificationRequest.updateMany({
          where: {
            offerId,
            status: "OPEN",
            offer: {
              companyId,
              source: "UPLOADED_BY_CANDIDATE",
              verificationStatus: "PENDING_VERIFICATION",
            },
          },
          data: {
            status: decision,
            decidedById: issuer.id,
            decisionNote: parsed.data.note,
            decidedAt: new Date(),
          },
        });
        if (!changed.count) return false;
        await transaction.offer.update({
          where: { id: offerId, companyId },
          data: {
            verificationStatus: decision === "CONFIRMED" ? "VERIFIED" : "REJECTED",
            ...(decision === "DENIED"
              ? {
                  fraudCase: {
                    upsert: {
                      create: { reason: "The named company denied issuing the uploaded letter" },
                      update: { reason: "The named company denied issuing the uploaded letter" },
                    },
                  },
                }
              : {}),
          },
        });
        if (decision === "DENIED") {
          const { documentSha256 } = await transaction.offer.findUniqueOrThrow({
            where: { id: offerId },
            select: { documentSha256: true },
          });
          if (documentSha256) {
            // The employer's denial is itself evidence, so it opens (or joins) a fraud case on the document.
            await fileReport(transaction, {
              subjectType: "DOCUMENT",
              subjectRef: documentSha256,
              subjectLabel: documentSha256,
              category: "FORGED_LETTER",
              reporterId: issuer.id,
              reporterEmail: null,
              offerId,
              evidenceSha256: documentSha256,
              description: `The named employer denied issuing this letter. Recruiter note: ${parsed.data.note}`,
            });
          }
        }
        await appendAudit(transaction, {
          actorId: issuer.id,
          entityType: "OFFER",
          entityId: offerId,
          action: decision === "CONFIRMED" ? "LETTER_CONFIRMED" : "LETTER_DENIED",
          metadata: { verification: decision === "CONFIRMED" ? "VERIFIED" : "REJECTED" },
        });
        return true;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    if (!reviewed) redirect("/hr/review?error=1");
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034")
      redirect("/hr/review?error=1");
    throw error;
  }
  redirect("/hr/review?reviewed=1");
}
