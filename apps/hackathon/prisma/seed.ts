import { Prisma, PrismaClient, type Company, type User } from "@prisma/client";
import { hash } from "bcryptjs";
import { demoAccounts } from "../lib/demo-accounts";
import { encryptBytes, makeCompanyKeys, sha256, signOffer, type SignedFields } from "../lib/crypto";
import { createOfferPdf } from "../lib/offer-pdf";
import { demoPdf, demoSamples } from "../lib/demo-samples";
import { extractOfferFields, reviewRules, summarizeRisk, templateSketch } from "../lib/fraud-rules";
import { appendAudit } from "../lib/audit-ledger";

const db = new PrismaClient();
const day = 86_400_000;

async function seed() {
  if (process.env.DEMO_MODE !== "true") throw new Error("Seed requires DEMO_MODE=true");
  const northfield = await db.institution.upsert({
    where: { domain: "northfield.test" }, update: {},
    create: { name: "Northfield Institute of Technology", domain: "northfield.test", city: "Pune" },
  });
  await db.institution.upsert({
    where: { domain: "riverside.test" }, update: {},
    create: { name: "Riverside College of Engineering", domain: "riverside.test", city: "Bengaluru" },
  });

  const companies = [
    { brandName: "Acme Technologies", domain: "acme.test", registrationId: "U12345MH2020PTC000001", status: "VERIFIED" },
    { brandName: "Globex Systems", domain: "globex.test", registrationId: "U12345MH2020PTC000002", status: "VERIFIED" },
    { brandName: "Initech Labs", domain: "initech.test", registrationId: "U12345MH2020PTC000003", status: "VERIFIED" },
    { brandName: "Umbrella Corp", domain: "umbrella.test", registrationId: "U12345MH2020PTC000004", status: "PENDING" },
    { brandName: "Acme Careers Pvt Ltd", domain: "acme-careers.co", registrationId: "U12345MH2020PTC000005", status: "BLACKLISTED" },
  ] as const;
  const companiesByDomain = new Map<string, string>();

  for (const company of companies) {
    const { domain, brandName, registrationId, status } = company;
    const result = await db.company.upsert({
      where: { registrationId }, update: {},
      create: {
        brandName, registrationId, status, legalName: brandName, website: `https://${domain}`,
        officialDomains: [domain],
        ...(status === "VERIFIED" ? { ...makeCompanyKeys(registrationId), verifiedAt: new Date() } : {}),
      },
    });
    companiesByDomain.set(domain, result.id);
  }
  const passwordHash = await hash("Demo@123", 12);
  let candidateCount = 0;
  for (const account of demoAccounts) {
    const { email, name, role } = account;
    const companyId = companiesByDomain.get(email.split("@")[1]);
    const institutionId = role === "CANDIDATE" || role === "COORDINATOR" ? northfield.id : undefined;
    await db.user.upsert({
      where: { email }, update: {},
      create: {
        name, email, role, passwordHash, companyId, institutionId,
        ...(role === "CANDIDATE" ? {
          candidate: {
            create: { candidateCode: `CAND-NF00${++candidateCount}`, skills: ["TypeScript", "SQL"] },
          },
        } : {}),
      },
    });
  }

  const recruiter = await db.user.findUniqueOrThrow({ where: { email: "priya.hr@acme.test" } });
  const candidate = await db.user.findUniqueOrThrow({ where: { email: "ravi@student.test" } });
  const company = await db.company.findUniqueOrThrow({ where: { id: recruiter.companyId ?? "" } });
  if (!company.privateKeyEnc) throw new Error("Seeded Acme company lacks signing keys");
  await seedSignedOffer(recruiter, candidate, company, company.privateKeyEnc);
  await seedRejectedOffer(recruiter, candidate, company);
  await seedCohort(passwordHash);
  await seedAuditSnapshots();
  await seedInvestigations(candidate);
}

/** One published blacklist entry and one fresh case, so the fraud workflow has something to show. */
async function seedInvestigations(candidate: User) {
  if (await db.investigation.count()) return;
  const [first, second] = await Promise.all(["admin1@offertrust.test", "admin2@offertrust.test"].map((email) =>
    db.user.findUniqueOrThrow({ where: { email }, select: { id: true } })));
  const now = new Date();
  await db.$transaction(async (transaction) => {
    const reason = "Lookalike of Acme Technologies’ domain used to demand a registration fee from candidates.";
    const listed = await transaction.investigation.create({
      data: {
        subjectType: "DOMAIN", subjectRef: "acme-careers.co", subjectLabel: "acme-careers.co", status: "BLACKLISTED",
        responseSkipReason: "External lookalike domain with no OfferTrust account to notify.",
        decisionReason: reason, decidedAt: now,
        reports: { create: { reporterId: candidate.id, category: "FEE_DEMAND",
          description: "Fictional demo report: an email from hr@acme-careers.co asked for a refundable training fee before joining." } },
        approvals: { create: [{ adminId: first.id, reason }, { adminId: second.id, reason: "Confirmed the domain is not on Acme’s official list and the fee demand." }] },
        entry: { create: {
          subjectType: "DOMAIN", subjectRef: "acme-careers.co", publicLabel: "acme-careers.co", category: "FEE_DEMAND", reason,
          reviewAt: new Date(now.getTime() + 365 * day),
        } },
      },
    });
    for (const action of ["CASE_OPENED", "INVESTIGATION_STARTED", "RESPONSE_NOT_APPLICABLE", "BLACKLIST_APPROVED", "BLACKLIST_APPROVED", "BLACKLISTED"]) {
      await appendAudit(transaction, { actorId: null, entityType: "INVESTIGATION", entityId: listed.id, action, metadata: { seeded: "true" } });
    }
    const open = await transaction.investigation.create({
      data: {
        subjectType: "UPI", subjectRef: "careers.fee@ybl", subjectLabel: "careers.fee@ybl",
        reports: { create: { reporterEmail: "student@example.test", category: "FEE_DEMAND",
          description: "Fictional demo report: a WhatsApp recruiter asked me to pay ₹2,500 to careers.fee@ybl to confirm my interview slot." } },
      },
    });
    await appendAudit(transaction, { actorId: null, entityType: "INVESTIGATION", entityId: open.id, action: "CASE_OPENED", metadata: { seeded: "true" } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30_000 });
}

async function seedRejectedOffer(recruiter: User, candidate: User, company: Company) {
  const offerCode = "OT-2026-SCAM23";
  if (await db.offer.findUnique({ where: { offerCode }, select: { id: true } })) return;
  const lines = demoSamples["fee-demand-acme.pdf"];
  const text = ["OFFERTRUST DEMO - FICTIONAL TEST DOCUMENT", ...lines].join("\n");
  const bytes = await demoPdf(lines);
  const risk = summarizeRisk(reviewRules({
    text, fields: extractOfferFields(text), company, blacklistedDomains: ["acme-careers.co"], hrEmails: [], edited: false,
  }));
  await db.offer.create({
    data: {
      offerCode, companyId: company.id, candidateId: candidate.id, candidateEmail: candidate.email, candidateName: candidate.name,
      role: "Graduate Operations Associate", location: "Pune", ctc: 1_400_000, fixed: 1_200_000, variable: 200_000,
      joiningDate: new Date("2027-04-15"), expiresAt: new Date("2027-03-15"), source: "UPLOADED_BY_CANDIDATE",
      verificationStatus: "REJECTED", documentSha256: sha256(bytes), documentBytes: encryptBytes(bytes, `offer:${offerCode}`),
      documentSketch: templateSketch(text, [company.brandName, company.legalName]),
      fraudScore: risk.score, fraudSignals: risk.signals,
      reviewRequest: { create: { status: "DENIED", decidedById: recruiter.id, decidedAt: new Date(),
        decisionNote: "Fictional reference letter for the fraud checks demo." } },
      fraudCase: { create: { reason: "Seeded example denied by the named company" } },
    },
  });
}

async function seedAuditSnapshots() {
  await db.$transaction(async (transaction) => {
    const [offers, events] = await Promise.all([
      transaction.offer.findMany({
        orderBy: { createdAt: "asc" },
        select: { id: true, offerCode: true, verificationStatus: true, offerStatus: true },
      }),
      transaction.auditEvent.findMany({
        where: { entityType: "OFFER" }, select: { entityId: true }, distinct: ["entityId"],
      }),
    ]);
    const recorded = new Set(events.map(({ entityId }) => entityId));
    for (const offer of offers) {
      if (recorded.has(offer.id)) continue;
      await appendAudit(transaction, {
        actorId: null, entityType: "OFFER", entityId: offer.id, action: "OFFER_SNAPSHOT",
        metadata: { code: offer.offerCode, verification: offer.verificationStatus, status: offer.offerStatus },
      });
    }
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30_000 });
}

/**
 * Fictional graduating cohort with signed offers, so insights and the coordinator dashboard have enough people to
 * clear the five-contributor threshold. Initech stays below it on purpose to show that small employers are not named.
 */
async function seedCohort(passwordHash: string) {
  if (await db.user.findUnique({ where: { email: "student01@northfield.test" }, select: { id: true } })) return;
  const institutions = await db.institution.findMany({ select: { id: true, domain: true } });
  const institution = (domain: string) => institutions.find((row) => row.domain === domain)!.id;
  const issuers = await Promise.all(["priya.hr@acme.test", "hr@globex.test", "hr@initech.test"].map((email) =>
    db.user.findUniqueOrThrow({ where: { email }, include: { company: true } })));
  const [acme, globex, initech] = issuers;
  const plans = [
    { issuer: acme, role: "Software Development Engineer", location: "Pune", base: 1_400_000, step: 50_000 },
    { issuer: globex, role: "Data Analyst", location: "Bengaluru", base: 800_000, step: 60_000 },
    { issuer: initech, role: "Graduate Operations Associate", location: "Pune", base: 520_000, step: 40_000 },
  ];
  const first = ["Aarav", "Diya", "Kabir", "Meera", "Ishaan", "Sara", "Vihaan", "Anika", "Reyansh", "Tara", "Arjun", "Nisha",
    "Dev", "Pooja", "Rohan", "Zoya", "Yash", "Kavya", "Neel", "Riya", "Omkar", "Sneha", "Farhan", "Leela"];
  const now = Date.now();
  for (let index = 1; index <= first.length; index++) {
    const northfield = index <= 16;
    const user = await db.user.create({
      data: {
        name: `${first[index - 1]} ${northfield ? "N." : "R."}`, passwordHash, role: "CANDIDATE",
        email: `student${String(index).padStart(2, "0")}@${northfield ? "northfield" : "riverside"}.test`,
        institutionId: institution(northfield ? "northfield.test" : "riverside.test"),
        candidate: { create: {
          candidateCode: `CAND-${northfield ? "NF" : "RV"}${100 + index}`, skills: ["SQL"],
          shareWithPlacementCell: index !== 5 && index !== 13, contributeToInsights: index % 4 !== 0,
        } },
      },
    });
    const plan = plans[index <= 10 ? 0 : index <= 18 ? 1 : 2];
    const offers = [{ plan, ctc: plan.base + ((index * 37) % 9) * plan.step }];
    // Two analysts also hold an engineering offer they declined, so one person can count in two groups.
    if (index === 11 || index === 12) offers.push({ plan: plans[0], ctc: plans[0].base + index * 20_000 });
    for (const [offerIndex, offer] of offers.entries()) {
      const company = offer.plan.issuer.company!;
      const status = offerIndex === 1 ? "DECLINED" : index === 7 ? "WITHDRAWN" : index % 5 === 0 ? "JOINED"
        : index % 3 === 0 || index % 4 === 1 ? "ACCEPTED" : index % 7 === 0 ? "DECLINED" : "OFFERED";
      const createdAt = new Date(now - (100 - index * 3 - offerIndex) * day);
      const fixed = Math.round(offer.ctc * 0.88 / 10_000) * 10_000;
      const fields: SignedFields = {
        offerCode: `OT-2026-C${String(index).padStart(2, "0")}${offerIndex ? "B" : "A"}`, companyId: company.id,
        issuedById: offer.plan.issuer.id, candidateEmail: user.email, candidateName: user.name,
        role: offer.plan.role, location: offer.plan.location, ctc: offer.ctc, fixed, variable: offer.ctc - fixed,
        joiningBonus: 0, currency: "INR", createdAt, joiningDate: new Date(now + 60 * day),
        expiresAt: new Date(now + 30 * day), documentSha256: null,
      };
      const pdf = await createOfferPdf(fields, company, process.env.APP_URL ?? "http://localhost:3000");
      fields.documentSha256 = sha256(pdf);
      await db.offer.create({
        data: {
          ...fields, candidateId: user.id, verificationStatus: "VERIFIED", offerStatus: status,
          withdrawnBy: status === "WITHDRAWN" ? "COMPANY" : null,
          statusReason: status === "WITHDRAWN" ? "Fictional demo: role closed after budget review." : null,
          signature: signOffer(fields, { registrationId: company.registrationId, privateKeyEnc: company.privateKeyEnc! }),
          documentBytes: encryptBytes(pdf, `offer:${fields.offerCode}`),
        },
      });
    }
  }
}

async function seedSignedOffer(
  recruiter: { id: string }, candidate: { id: string; name: string; email: string },
  company: { id: string; brandName: string; registrationId: string; neverChargesFees: boolean },
  privateKeyEnc: Uint8Array,
) {
  const offerCode = "OT-2026-ACME23";
  if (await db.offer.findUnique({ where: { offerCode }, select: { id: true } })) return;
  const now = new Date();
  const fields: SignedFields = {
    offerCode, companyId: company.id, issuedById: recruiter.id, candidateEmail: candidate.email,
    candidateName: candidate.name, role: "Software Development Engineer", location: "Pune",
    ctc: 1_600_000, fixed: 1_400_000, variable: 200_000, joiningBonus: 0, currency: "INR",
    createdAt: now, joiningDate: new Date(now.getTime() + 90 * day),
    expiresAt: new Date(now.getTime() + 21 * day), documentSha256: null,
  };
  const pdf = await createOfferPdf(fields, company, process.env.APP_URL ?? "http://localhost:3000");
  fields.documentSha256 = sha256(pdf);
  await db.offer.create({
    data: {
      ...fields, candidateId: candidate.id, verificationStatus: "VERIFIED",
      signature: signOffer(fields, { registrationId: company.registrationId, privateKeyEnc }),
      documentBytes: encryptBytes(pdf, `offer:${offerCode}`),
    },
  });
}

seed()
  .catch((error: unknown) => { console.error(error); process.exitCode = 1; })
  .finally(() => db.$disconnect());
