/**
 * PostgreSQL regressions for the release-blocking audit findings and the main recovery paths.
 * Run with `npm run test:integration` against a disposable, migrated database.
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { createCandidate, createCompany, createOffer, unique } from "./fixtures";
import { db } from "@/lib/db";
import { checkLedger } from "@/lib/audit-ledger";
import { applyCandidateTransition } from "@/lib/candidate-offers";
import { demoPdf } from "@/lib/demo-samples";
import { purgeExpiredDrafts } from "@/lib/drafts";
import { syncBlacklistEffect } from "@/lib/investigations";
import { analyzeLetter } from "@/lib/letter-analysis";
import { serializableTransaction } from "@/lib/transactions";

delete process.env.LLM_API_KEY; // The optional AI step stays off, so results are deterministic.

afterAll(() => db.$disconnect());

/** A text PDF letter for `role` stating `ctc`, wrapped as an upload. */
async function letter(role: string, ctc: string, extra: string[] = []) {
  const bytes = await demoPdf([
    "Candidate: Fixture Person",
    `Role: ${role}`,
    "Location: Pune",
    `Annual CTC: INR ${ctc}`,
    `Fixed: INR ${ctc}`,
    "Variable: INR 0",
    ...extra,
  ]);
  return new File([Buffer.from(bytes)], "letter.pdf", { type: "application/pdf" });
}

describe("P1: public PDF checks never depend on private salaries", () => {
  it("ignores opted-out salaries and small cohorts, and uses only the published median", async () => {
    const role = `Benchmark Role ${unique()}`;
    const company = await createCompany();
    const check = async () => {
      const { score, signals } = await analyzeLetter(await letter(role, "29,00,000"));
      return { score, codes: signals.map(({ code }) => code).sort() };
    };
    const baseline = await check();
    expect(baseline.codes).not.toContain("CTC_OUTLIER");

    // Four opted-in people: below the publication threshold, so no benchmark exists yet.
    for (let index = 0; index < 4; index++) {
      const person = await createCandidate({ contributeToInsights: true });
      await createOffer({ companyId: company.id, candidateId: person.id, role, ctc: 500_000 });
    }
    // One opted-out person whose salary must never matter.
    const private1 = await createCandidate({ contributeToInsights: false });
    const privateOffer = await createOffer({
      companyId: company.id,
      candidateId: private1.id,
      role,
      ctc: 100,
    });
    expect(await check()).toEqual(baseline);
    await db.offer.update({ where: { id: privateOffer.id }, data: { ctc: 90_000_000 } });
    expect(await check()).toEqual(baseline);

    // A fifth opted-in person makes the median publishable; now it, and only it, is the comparison.
    const fifth = await createCandidate({ contributeToInsights: true });
    await createOffer({ companyId: company.id, candidateId: fifth.id, role, ctc: 500_000 });
    const published = await check();
    expect(published.codes).toContain("CTC_OUTLIER");
    await db.offer.update({ where: { id: privateOffer.id }, data: { ctc: 100 } });
    expect(await check()).toEqual(published);

    // Opting out removes a contribution on the next read.
    await db.candidateProfile.update({ where: { userId: fifth.id }, data: { contributeToInsights: false } });
    expect(await check()).toEqual(baseline);
  });
});

describe("P1: a blacklisted employer's offers cannot be accepted or joined", () => {
  const change = (
    candidateId: string,
    offerCode: string,
    next: "ACCEPTED" | "DECLINED" | "JOINED" | "WITHDRAWN",
  ) =>
    serializableTransaction((transaction) =>
      applyCandidateTransition(transaction, { candidateId, offerCode, next }),
    );

  it("blocks accept and join after blacklisting, still allows decline and withdraw, and audits once", async () => {
    const company = await createCompany();
    const candidate = await createCandidate();
    const open = await createOffer({ companyId: company.id, candidateId: candidate.id });
    const accepted = await createOffer({
      companyId: company.id,
      candidateId: candidate.id,
      offerStatus: "ACCEPTED",
    });
    await db.company.update({ where: { id: company.id }, data: { status: "BLACKLISTED" } });

    expect(await change(candidate.id, open.offerCode, "ACCEPTED")).toBe("error");
    expect(await change(candidate.id, accepted.offerCode, "JOINED")).toBe("error");
    expect(await change(candidate.id, open.offerCode, "DECLINED")).toBe("updated");
    expect(await change(candidate.id, accepted.offerCode, "WITHDRAWN")).toBe("updated");

    const rows = await db.offer.findMany({ where: { id: { in: [open.id, accepted.id] } } });
    expect(Object.fromEntries(rows.map((row) => [row.id, row.offerStatus]))).toEqual({
      [open.id]: "DECLINED",
      [accepted.id]: "WITHDRAWN",
    });
    expect(
      await db.auditEvent.count({ where: { entityType: "OFFER", entityId: { in: [open.id, accepted.id] } } }),
    ).toBe(2);
  });

  it("still allows accepting while the employer stays verified", async () => {
    const company = await createCompany();
    const candidate = await createCandidate();
    const offer = await createOffer({ companyId: company.id, candidateId: candidate.id });
    expect(await change(candidate.id, offer.offerCode, "ACCEPTED")).toBe("updated");
  });
});

describe("P1: overturning one of several sanctions keeps the restriction", () => {
  async function entry(subjectRef: string) {
    const investigation = await db.investigation.create({
      data: { subjectType: "COMPANY", subjectRef, subjectLabel: "Fixture", status: "BLACKLISTED" },
    });
    return db.blacklistEntry.create({
      data: {
        investigationId: investigation.id,
        subjectType: "COMPANY",
        subjectRef,
        publicLabel: "Fixture",
        category: "OTHER",
        reason: "Fixture public summary",
        reviewAt: new Date(Date.now() + 86_400_000),
      },
    });
  }
  const revoke = (id: string) =>
    db.blacklistEntry.update({ where: { id }, data: { status: "REVOKED_ON_APPEAL" } });
  const status = async (id: string) => (await db.company.findUniqueOrThrow({ where: { id } })).status;
  const subject = (subjectRef: string) => ({ subjectType: "COMPANY" as const, subjectRef });

  for (const order of [
    [0, 1],
    [1, 0],
  ]) {
    it(`lifts the company restriction only after the last entry is overturned (order ${order})`, async () => {
      const company = await createCompany();
      const entries = [await entry(company.id), await entry(company.id)];
      await serializableTransaction((transaction) => syncBlacklistEffect(transaction, subject(company.id)));
      expect(await status(company.id)).toBe("BLACKLISTED");

      await revoke(entries[order[0]].id);
      await serializableTransaction((transaction) => syncBlacklistEffect(transaction, subject(company.id)));
      expect(await status(company.id)).toBe("BLACKLISTED");

      await revoke(entries[order[1]].id);
      await serializableTransaction((transaction) => syncBlacklistEffect(transaction, subject(company.id)));
      expect(await status(company.id)).toBe("VERIFIED");
    });
  }

  it("never promotes a company that was rejected for other reasons", async () => {
    const company = await createCompany("PENDING");
    await db.company.update({ where: { id: company.id }, data: { status: "REJECTED" } });
    await serializableTransaction((transaction) => syncBlacklistEffect(transaction, subject(company.id)));
    expect(await status(company.id)).toBe("REJECTED");
  });
});

describe("concurrent writes share the audit ledger safely", () => {
  it("commits every independent write with exactly one matching audit event and an intact chain", async () => {
    const company = await createCompany();
    const pairs = await Promise.all(
      Array.from({ length: 6 }, async () => {
        const candidate = await createCandidate();
        return { candidate, offer: await createOffer({ companyId: company.id, candidateId: candidate.id }) };
      }),
    );
    const results = await Promise.all(
      pairs.map(({ candidate, offer }) =>
        serializableTransaction((transaction) =>
          applyCandidateTransition(transaction, {
            candidateId: candidate.id,
            offerCode: offer.offerCode,
            next: "DECLINED",
          }),
        ).catch((error: { code?: string }) => error.code ?? "failed"),
      ),
    );
    // Retries absorb most conflicts; any write still refused must leave no partial state behind.
    for (const [index, { offer }] of pairs.entries()) {
      const [row, events] = await Promise.all([
        db.offer.findUniqueOrThrow({ where: { id: offer.id } }),
        db.auditEvent.count({ where: { entityType: "OFFER", entityId: offer.id } }),
      ]);
      if (results[index] === "updated") {
        expect(row.offerStatus).toBe("DECLINED");
        expect(events).toBe(1);
      } else {
        expect(row.offerStatus).toBe("OFFERED");
        expect(events).toBe(0);
      }
    }
    expect(results.filter((result) => result === "updated").length).toBeGreaterThanOrEqual(4);
    const [rows, head] = await Promise.all([
      db.auditEvent.findMany({ orderBy: { sequence: "asc" } }),
      db.auditLedgerHead.findUniqueOrThrow({ where: { id: 1 } }),
    ]);
    expect(checkLedger(rows, head).valid).toBe(true);
  });
});

describe("upload draft retention", () => {
  it("purges expired drafts and keeps fresh ones", async () => {
    const [stale, fresh] = [await createCandidate(), await createCandidate()];
    const draft = (ownerId: string, expiresAt: Date) =>
      db.uploadDraft.create({
        data: {
          ownerId,
          token: crypto.randomUUID(),
          documentBytes: Buffer.from("ciphertext"),
          documentSha256: "0".repeat(64),
          documentSketch: [],
          fraudSignals: [],
          expiresAt,
        },
      });
    await draft(stale.id, new Date(Date.now() - 1_000));
    await draft(fresh.id, new Date(Date.now() + 30 * 60_000));
    expect(await purgeExpiredDrafts(db)).toBeGreaterThanOrEqual(1);
    expect(await db.uploadDraft.findUnique({ where: { ownerId: stale.id } })).toBeNull();
    expect(await db.uploadDraft.findUnique({ where: { ownerId: fresh.id } })).not.toBeNull();
  });
});

describe("blacklist lookup", () => {
  it("finds a listed domain even with more than 5,000 active entries", async () => {
    const batch = unique();
    // 5,001 unrelated active entries, then the one the letter mentions.
    await db.$executeRaw`
      INSERT INTO "Investigation" ("id", "subjectType", "subjectRef", "subjectLabel", "status", "updatedAt")
      SELECT ${batch} || '-' || g, 'DOMAIN', 'filler-' || g || '-' || ${batch} || '.test', 'filler', 'BLACKLISTED', now()
      FROM generate_series(1, 5002) AS g`;
    await db.$executeRaw`
      INSERT INTO "BlacklistEntry" ("id", "investigationId", "subjectType", "subjectRef", "publicLabel",
                                    "category", "reason", "status", "reviewAt")
      SELECT "id", "id", 'DOMAIN', "subjectRef", "subjectRef", 'OTHER', 'Fixture', 'ACTIVE', now() + interval '1 year'
      FROM "Investigation" WHERE "id" LIKE ${batch} || '-%'`;
    const target = `filler-5002-${batch}.test`;
    const { signals } = await analyzeLetter(
      await letter("Fixture Analyst", "5,00,000", [`Write to hr@${target} to accept.`]),
    );
    expect(signals.map(({ code }) => code)).toContain("BLACKLIST_MATCH");
    const neighbour = await analyzeLetter(
      await letter("Fixture Analyst", "5,00,000", [`Write to hr@${target}.example.com to accept.`]),
    );
    expect(neighbour.signals.map(({ code }) => code)).not.toContain("BLACKLIST_MATCH");
  });
});

describe("shared rate limit", () => {
  it("enforces one budget across separate server instances", async () => {
    const key = `test:${unique()}`;
    vi.resetModules();
    const first = await import("@/lib/rate-limit");
    vi.resetModules();
    const second = await import("@/lib/rate-limit");
    // Each module copy has its own in-memory map, like two serverless instances.
    expect(first.allowRequest).not.toBe(second.allowRequest);
    const results = [
      await first.allowSharedRequest(key, 3, 60_000),
      await second.allowSharedRequest(key, 3, 60_000),
      await first.allowSharedRequest(key, 3, 60_000),
      await second.allowSharedRequest(key, 3, 60_000),
      await first.allowSharedRequest(key, 3, 60_000),
    ];
    expect(results).toEqual([true, true, true, false, false]);
  });
});
