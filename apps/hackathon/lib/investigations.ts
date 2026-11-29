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
 * Applies (or, after a successful appeal, reverses) the account-level effect of a blacklist entry.
 * On reversal a company returns to VERIFIED only if it still has a verification date and signing key.
 */
export async function setBlacklistEffect(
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
        select: { verifiedAt: true, publicKey: true },
      });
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
