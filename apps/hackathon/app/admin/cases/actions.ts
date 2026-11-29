"use server";

import { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/access";
import { appendAudit } from "@/lib/audit-ledger";
import { db } from "@/lib/db";
import { syncBlacklistEffect } from "@/lib/investigations";
import {
  caseActions,
  publicLabel,
  requiredApprovals,
  responseWindowDays,
  reviewAfterDays,
} from "@/lib/investigation-rules";
import { day } from "@/lib/time";
import { trySerializable as serializable } from "@/lib/transactions";

const actions = ["start", "requestResponse", "skipResponse", "closeWindow", "dismiss", "approve"] as const;
type CaseAction = (typeof actions)[number];
const needsReason = new Set<CaseAction>(["skipResponse", "dismiss", "approve"]);
const reason = z.string().trim().min(10).max(1000);
/** Text shown on the public blacklist. Short, so reviewers write a summary rather than paste evidence. */
const publicSummary = z.string().trim().min(10).max(280);

/**
 * Admin only. Moves an investigation through its workflow if caseActions allows the step for this admin.
 * Each write is guarded by the status and updatedAt read earlier, and blacklisting needs two separate admin approvals.
 */
export async function updateCase(id: string, action: CaseAction, form: FormData) {
  const admin = await requireUser("ADMIN");
  const parsed = z.object({ id: z.cuid(), action: z.enum(actions) }).safeParse({ id, action });
  const note = reason.safeParse(form.get("reason") ?? "");
  const path = `/admin/cases/${parsed.success ? parsed.data.id : ""}`;
  if (!parsed.success || (needsReason.has(action) && !note.success)) redirect(`${path}?error=reason`);
  const text = note.success ? note.data : "";
  // Only the final approval publishes, and it must carry a summary written for the public list.
  // The internal approval reasons are never copied there.
  const summary = publicSummary.safeParse(form.get("publicSummary") ?? "");

  const done = await serializable(async (transaction) => {
    const current = await transaction.investigation.findUnique({
      where: { id },
      include: {
        reports: { select: { reporterId: true, category: true }, orderBy: { createdAt: "asc" } },
        approvals: { select: { adminId: true, reason: true }, orderBy: { createdAt: "asc" } },
        _count: { select: { responses: true } },
      },
    });
    if (!current) return false;
    const now = new Date();
    const allowed = caseActions(
      {
        ...current,
        responseCount: current._count.responses,
        approverIds: current.approvals.map(({ adminId }) => adminId),
        reporterIds: current.reports.flatMap(({ reporterId }) => (reporterId ? [reporterId] : [])),
      },
      admin.id,
      now,
    );
    if (!allowed[action]) return false;
    const audit = (event: string, metadata: Record<string, string> = {}) =>
      appendAudit(transaction, {
        actorId: admin.id,
        entityType: "INVESTIGATION",
        entityId: id,
        action: event,
        metadata,
      });
    // Optimistic lock: the update only applies if nobody changed the case since it was read.
    const where = { id, status: current.status, updatedAt: current.updatedAt };
    const move = async (data: Prisma.InvestigationUpdateManyMutationInput) =>
      (await transaction.investigation.updateMany({ where, data })).count === 1;

    switch (action) {
      case "start":
        if (!(await move({ status: "UNDER_INVESTIGATION", assignedAdminId: admin.id }))) return false;
        await audit("INVESTIGATION_STARTED");
        return true;
      case "requestResponse": {
        const due = new Date(now.getTime() + responseWindowDays * day);
        if (!(await move({ status: "AWAITING_RESPONSE", responseDueAt: due }))) return false;
        await audit("RESPONSE_REQUESTED", { dueAt: due.toISOString() });
        return true;
      }
      case "skipResponse":
        if (!(await move({ responseSkipReason: text }))) return false;
        await audit("RESPONSE_NOT_APPLICABLE", { reason: text });
        return true;
      case "closeWindow":
        if (!(await move({ responseDueAt: now }))) return false;
        await audit("RESPONSE_WINDOW_CLOSED");
        return true;
      case "dismiss":
        if (!(await move({ status: "DISMISSED", decisionReason: text, decidedAt: now }))) return false;
        await audit("CASE_DISMISSED", { reason: text });
        return true;
      case "approve": {
        const approvals = [...current.approvals, { adminId: admin.id, reason: text }];
        const publishing = approvals.length >= requiredApprovals;
        if (publishing && !summary.success) return "summary";
        await transaction.blacklistApproval.create({
          data: { investigationId: id, adminId: admin.id, reason: text },
        });
        await audit("BLACKLIST_APPROVED", { reason: text });
        // Below the threshold, only bump updatedAt so a racing approval fails the optimistic lock.
        if (!publishing || !summary.success) return move({ updatedAt: now });
        const publicReason = summary.data;
        if (!(await move({ status: "BLACKLISTED", decisionReason: publicReason, decidedAt: now })))
          return false;
        await transaction.blacklistEntry.create({
          data: {
            investigationId: id,
            subjectType: current.subjectType,
            subjectRef: current.subjectRef,
            publicLabel: publicLabel(current.subjectType, current.subjectLabel),
            category: current.reports[0]?.category ?? "OTHER",
            reason: publicReason,
            reviewAt: new Date(now.getTime() + reviewAfterDays * day),
          },
        });
        await syncBlacklistEffect(transaction, current);
        await audit("BLACKLISTED", { approvals: String(approvals.length) });
        return true;
      }
    }
  });
  if (done === "summary") redirect(`${path}?error=summary`);
  redirect(done ? `${path}?updated=1` : `${path}?error=state`);
}

/**
 * Admin only. Upholds or overturns a pending appeal on an active blacklist entry. The deciding admin
 * must not have approved the original blacklist; overturning lifts the blacklist effect.
 */
export async function decideAppeal(appealId: string, decision: "UPHELD" | "OVERTURNED", form: FormData) {
  const admin = await requireUser("ADMIN");
  const parsed = z
    .object({ appealId: z.cuid(), decision: z.enum(["UPHELD", "OVERTURNED"]) })
    .safeParse({ appealId, decision });
  const note = reason.safeParse(form.get("reason") ?? "");
  const appeal = parsed.success
    ? await db.appeal.findUnique({
        where: { id: appealId },
        select: { entry: { select: { investigationId: true } } },
      })
    : null;
  if (!appeal) redirect("/admin?error=1");
  const path = `/admin/cases/${appeal.entry.investigationId}`;
  if (!note.success) redirect(`${path}?error=reason`);

  const done = await serializable(async (transaction) => {
    const current = await transaction.appeal.findUnique({
      where: { id: appealId },
      include: {
        entry: { include: { investigation: { select: { approvals: { select: { adminId: true } } } } } },
      },
    });
    // The reviewer must be independent of the original blacklist decision.
    if (
      !current ||
      current.status !== "PENDING" ||
      current.entry.status !== "ACTIVE" ||
      current.entry.investigation.approvals.some(({ adminId }) => adminId === admin.id)
    )
      return false;
    const changed = await transaction.appeal.updateMany({
      where: { id: appealId, status: "PENDING" },
      data: { status: decision, decidedById: admin.id, decisionReason: note.data, decidedAt: new Date() },
    });
    if (!changed.count) return false;
    if (decision === "OVERTURNED") {
      await transaction.blacklistEntry.update({
        where: { id: current.entryId },
        data: { status: "REVOKED_ON_APPEAL" },
      });
      // Lifts the restriction only if no other active entry for the same subject remains.
      await syncBlacklistEffect(transaction, current.entry);
    }
    await appendAudit(transaction, {
      actorId: admin.id,
      entityType: "INVESTIGATION",
      entityId: current.entry.investigationId,
      action: decision === "OVERTURNED" ? "APPEAL_OVERTURNED" : "APPEAL_UPHELD",
      metadata: { reason: note.data },
    });
    return true;
  });
  redirect(done ? `${path}?updated=1` : `${path}?error=state`);
}
