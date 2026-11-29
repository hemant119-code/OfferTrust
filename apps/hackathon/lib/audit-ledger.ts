import type { Prisma } from "@prisma/client";
import { sha256 } from "./crypto";

export const genesisHash = "0".repeat(64);
type LedgerFields = {
  sequence: number;
  actorId: string | null;
  entityType: string;
  entityId: string;
  action: string;
  metadata: Prisma.JsonValue;
  at: Date;
};
type LedgerRow = LedgerFields & { prevHash: string; hash: string };

function canonical(value: Prisma.JsonValue): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  return `{${Object.entries(value).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([key, inner]) => `${JSON.stringify(key)}:${canonical(inner ?? null)}`).join(",")}}`;
}

export function ledgerHash(prevHash: string, row: LedgerFields) {
  return sha256(Buffer.from(prevHash + canonical({
    sequence: row.sequence, actorId: row.actorId, entityType: row.entityType, entityId: row.entityId,
    action: row.action, metadata: row.metadata, at: row.at.toISOString(),
  })));
}

export function checkLedger(rows: LedgerRow[], head: { sequence: number; hash: string }) {
  let prevHash = genesisHash;
  for (const [index, row] of rows.entries()) {
    if (row.sequence !== index + 1 || row.prevHash !== prevHash || ledgerHash(prevHash, row) !== row.hash) {
      return { valid: false, checked: index, firstBroken: index + 1 };
    }
    prevHash = row.hash;
  }
  return head.sequence === rows.length && head.hash === prevHash
    ? { valid: true, checked: rows.length, firstBroken: null }
    : { valid: false, checked: rows.length, firstBroken: rows.length + 1 };
}

export async function appendAudit(transaction: Prisma.TransactionClient, input: {
  actorId: string | null; entityType: string; entityId: string; action: string; metadata?: Record<string, string>;
}) {
  // Updating the singleton holds its row lock until the surrounding mutation commits.
  const head = await transaction.auditLedgerHead.update({
    where: { id: 1 }, data: { sequence: { increment: 1 } }, select: { sequence: true, hash: true },
  });
  const row = { ...input, sequence: head.sequence, metadata: input.metadata ?? {}, at: new Date() };
  const hash = ledgerHash(head.hash, row);
  await transaction.auditEvent.create({ data: { ...row, prevHash: head.hash, hash } });
  await transaction.auditLedgerHead.update({ where: { id: 1 }, data: { hash } });
}
