"use server";

import { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/access";
import { appendAudit } from "@/lib/audit-ledger";
import { db } from "@/lib/db";
import { canRespond, isSubject } from "@/lib/investigation-rules";
import { allowRequest } from "@/lib/rate-limit";

const explanation = z.string().trim().min(20).max(3000);

async function serializable(work: (transaction: Prisma.TransactionClient) => Promise<boolean>) {
  try {
    return await db.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return false;
    throw error;
  }
}

/**
 * Any signed-in user, including blacklisted ones, rate limited to 10 per minute. Records a reply only when the
 * caller is the subject of the investigation and its response window is open.
 */
export async function respondToCase(investigationId: string, form: FormData) {
  const user = await requireUser(undefined, { allowBlacklisted: true });
  const text = explanation.safeParse(form.get("explanation") ?? "");
  if (!z.cuid().safeParse(investigationId).success || !text.success) redirect("/cases?error=length");
  if (!allowRequest(`case-reply:${user.id}`, 10, 60_000)) redirect("/cases?error=state");
  const done = await serializable(async (transaction) => {
    const current = await transaction.investigation.findUnique({
      where: { id: investigationId },
      select: { subjectType: true, subjectRef: true, status: true, responseDueAt: true },
    });
    if (!current || !isSubject(user, current) || !canRespond(current)) return false;
    await transaction.subjectResponse.create({
      data: { investigationId, responderId: user.id, explanation: text.data },
    });
    await appendAudit(transaction, {
      actorId: user.id,
      entityType: "INVESTIGATION",
      entityId: investigationId,
      action: "SUBJECT_RESPONDED",
    });
    return true;
  });
  redirect(done ? "/cases?replied=1" : "/cases?error=state");
}

/**
 * Any signed-in user, including blacklisted ones, rate limited to 5 per minute. Only the subject of an active
 * blacklist entry may appeal, and only one appeal per entry can be pending at a time.
 */
export async function fileAppeal(entryId: string, form: FormData) {
  const user = await requireUser(undefined, { allowBlacklisted: true });
  const text = explanation.safeParse(form.get("explanation") ?? "");
  if (!z.cuid().safeParse(entryId).success || !text.success) redirect("/cases?error=length");
  if (!allowRequest(`appeal:${user.id}`, 5, 60_000)) redirect("/cases?error=state");
  const done = await serializable(async (transaction) => {
    const entry = await transaction.blacklistEntry.findUnique({
      where: { id: entryId },
      select: {
        investigationId: true,
        subjectType: true,
        subjectRef: true,
        status: true,
        appeals: { where: { status: "PENDING" }, select: { id: true } },
      },
    });
    if (!entry || entry.status !== "ACTIVE" || entry.appeals.length || !isSubject(user, entry)) return false;
    await transaction.appeal.create({ data: { entryId, appellantId: user.id, explanation: text.data } });
    await appendAudit(transaction, {
      actorId: user.id,
      entityType: "INVESTIGATION",
      entityId: entry.investigationId,
      action: "APPEAL_FILED",
    });
    return true;
  });
  redirect(done ? "/cases?appealed=1" : "/cases?error=state");
}
