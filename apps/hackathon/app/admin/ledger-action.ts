"use server";

import { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/access";
import { checkLedger } from "@/lib/audit-ledger";
import { db } from "@/lib/db";

export async function verifyLedger() {
  await requireUser("ADMIN");
  const [rows, head] = await db.$transaction([
    db.auditEvent.findMany({ orderBy: { sequence: "asc" } }),
    db.auditLedgerHead.findUniqueOrThrow({ where: { id: 1 } }),
  ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  return checkLedger(rows, head);
}
