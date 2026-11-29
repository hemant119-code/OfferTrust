import { describe, expect, it } from "vitest";
import { appendAudit, checkLedger, genesisHash } from "../lib/audit-ledger";

/** An in-memory stand-in for the transaction client: one ledger head row and an event list. */
function fakeTransaction() {
  const head = { sequence: 0, hash: genesisHash };
  const events: Record<string, unknown>[] = [];
  const client = {
    auditLedgerHead: {
      update: async ({ data }: { data: { sequence?: { increment: number }; hash?: string } }) => {
        if (data.sequence) head.sequence += data.sequence.increment;
        if (data.hash) head.hash = data.hash;
        return { ...head };
      },
    },
    auditEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        events.push(data);
        return data;
      },
    },
  };
  return { client: client as never, head, events };
}

describe("appending audit events", () => {
  it("chains each event to the previous hash and moves the ledger head", async () => {
    const { client, head, events } = fakeTransaction();
    await appendAudit(client, { actorId: "u1", entityType: "Offer", entityId: "o1", action: "ISSUED" });
    await appendAudit(client, {
      actorId: null,
      entityType: "Offer",
      entityId: "o1",
      action: "ACCEPTED",
      metadata: { via: "candidate" },
    });
    expect(events).toHaveLength(2);
    expect(events[0].prevHash).toBe(genesisHash);
    expect(events[1].prevHash).toBe(events[0].hash);
    expect(head).toEqual({ sequence: 2, hash: events[1].hash });
    expect(events[0].metadata).toEqual({});
  });

  it("produces rows that the integrity check accepts", async () => {
    const { client, head, events } = fakeTransaction();
    for (const action of ["ISSUED", "VIEWED", "ACCEPTED"]) {
      await appendAudit(client, { actorId: "u1", entityType: "Offer", entityId: "o1", action });
    }
    expect(checkLedger(events as never, head)).toEqual({ valid: true, checked: 3, firstBroken: null });
  });
});
