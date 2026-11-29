import "server-only";
import type { Prisma, ReportCategory, ReportSubject } from "@prisma/client";
import { appendAudit } from "@/lib/audit-ledger";
import { openStatuses } from "@/lib/investigation-rules";

/** Attaches the report to the open case for the same identifier, or opens a new case. */
export async function fileReport(
  transaction: Prisma.TransactionClient,
  input: {
    subjectType: ReportSubject;
    subjectRef: string;
    subjectLabel: string;
    category: ReportCategory;
    description: string;
    reporterId: string | null;
    reporterEmail: string | null;
    offerId: string | null;
    evidenceSha256: string | null;
  },
) {
  const { subjectType, subjectRef, subjectLabel, ...report } = input;
  const existing = await transaction.investigation.findFirst({
    where: { subjectType, subjectRef, status: { in: [...openStatuses] } },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  const investigation =
    existing ??
    (await transaction.investigation.create({
      data: { subjectType, subjectRef, subjectLabel },
      select: { id: true },
    }));
  const created = await transaction.fraudReport.create({
    data: { ...report, investigationId: investigation.id },
    select: { id: true },
  });
  await appendAudit(transaction, {
    actorId: input.reporterId,
    entityType: "INVESTIGATION",
    entityId: investigation.id,
    action: existing ? "REPORT_GROUPED" : "CASE_OPENED",
    metadata: { reportId: created.id, category: input.category, subjectType },
  });
  return { investigationId: investigation.id, grouped: Boolean(existing) };
}

/**
 * Recomputes the account-level restriction for a subject from ALL of its ACTIVE blacklist entries, inside
 * the caller's transaction. Call it after creating or revoking an entry. Several cases can each produce an
 * entry for the same subject, so overturning one appeal must not lift a restriction another entry still
 * supports. The restriction is lifted only when the last active entry is gone.
 * Returns whether the subject is still restricted.
 */
export async function syncBlacklistEffect(
  transaction: Prisma.TransactionClient,
  subject: { subjectType: ReportSubject; subjectRef: string },
) {
  const remaining = await transaction.blacklistEntry.count({
    where: { subjectType: subject.subjectType, subjectRef: subject.subjectRef, status: "ACTIVE" },
  });
  await setBlacklistEffect(transaction, subject, remaining > 0);
  return remaining > 0;
}

/**
 * Applies or reverses the account-level effect of a blacklist. Use syncBlacklistEffect instead of calling
 * this directly. On reversal a company returns to VERIFIED only if it still has a verification date and
 * signing key.
 */
async function setBlacklistEffect(
  transaction: Prisma.TransactionClient,
  subject: { subjectType: ReportSubject; subjectRef: string },
  active: boolean,
) {
  if (subject.subjectType === "COMPANY") {
    if (active) {
      await transaction.company.update({
        where: { id: subject.subjectRef },
        data: { status: "BLACKLISTED" },
      });
    } else {
      const company = await transaction.company.findUniqueOrThrow({
        where: { id: subject.subjectRef },
        select: { status: true, verifiedAt: true, publicKey: true },
      });
      // Only undo a blacklist; never promote a company that was rejected for other reasons.
      if (company.status !== "BLACKLISTED") return;
      await transaction.company.update({
        where: { id: subject.subjectRef },
        data: { status: company.verifiedAt && company.publicKey ? "VERIFIED" : "PENDING" },
      });
    }
  } else if (subject.subjectType === "RECRUITER" || subject.subjectType === "CANDIDATE") {
    await transaction.user.update({ where: { id: subject.subjectRef }, data: { isBlacklisted: active } });
  }
  // External identifiers have no account; uploads are matched against active entries instead.
}
