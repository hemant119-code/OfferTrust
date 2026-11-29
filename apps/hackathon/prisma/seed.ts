import { Prisma, PrismaClient, type Company, type User } from "@prisma/client";
import { hash } from "bcryptjs";
import { demoAccounts } from "../lib/demo-accounts";
import { encryptBytes, makeCompanyKeys, sha256, signOffer, type SignedFields } from "../lib/crypto";
import { createOfferPdf } from "../lib/offer-pdf";
import { demoPdf, demoSamples } from "../lib/demo-samples";
import { extractOfferFields, reviewRules, summarizeRisk, templateSketch } from "../lib/fraud-rules";
import { appendAudit } from "../lib/audit-ledger";
import { normalizeIdentifier, publicLabel } from "../lib/investigation-rules";

const db = new PrismaClient();
const day = 86_400_000;

async function seed() {
  if (process.env.DEMO_MODE !== "true") throw new Error("Seed requires DEMO_MODE=true");
  const northfield = await db.institution.upsert({
    where: { domain: "northfield.test" },
    update: {},
    create: { name: "Northfield Institute of Technology", domain: "northfield.test", city: "Pune" },
  });
  await db.institution.upsert({
    where: { domain: "riverside.test" },
    update: {},
    create: { name: "Riverside College of Engineering", domain: "riverside.test", city: "Bengaluru" },
  });
  for (const inst of [
    { name: "Eastview College of Science", domain: "eastview.test", city: "Hyderabad" },
    { name: "Summit University", domain: "summit.test", city: "Delhi" },
    { name: "Lakeshore Institute of Management", domain: "lakeshore.test", city: "Mumbai" },
    { name: "Meridian Engineering College", domain: "meridian.test", city: "Chennai" },
    { name: "Westgate Institute of Technology", domain: "westgate.test", city: "Kolkata" },
    { name: "Highland College of Applied Sciences", domain: "highland.test", city: "Jaipur" },
    { name: "Central Technical University", domain: "central.test", city: "Ahmedabad" },
    { name: "Valley Technology Institute", domain: "valleytech.test", city: "Coimbatore" },
  ]) {
    await db.institution.upsert({ where: { domain: inst.domain }, update: {}, create: inst });
  }

  const companies = [
    {
      brandName: "Acme Technologies",
      domain: "acme.test",
      registrationId: "U12345MH2020PTC000001",
      status: "VERIFIED",
    },
    {
      brandName: "Globex Systems",
      domain: "globex.test",
      registrationId: "U12345MH2020PTC000002",
      status: "VERIFIED",
    },
    {
      brandName: "Initech Labs",
      domain: "initech.test",
      registrationId: "U12345MH2020PTC000003",
      status: "VERIFIED",
    },
    {
      brandName: "Veridian Technologies",
      domain: "veridian.test",
      registrationId: "U12345MH2020PTC000006",
      status: "VERIFIED",
    },
    {
      brandName: "Pinnacle Software",
      domain: "pinnacle.test",
      registrationId: "U12345MH2020PTC000007",
      status: "VERIFIED",
    },
    {
      brandName: "Zephyr Analytics",
      domain: "zephyr.test",
      registrationId: "U12345MH2020PTC000008",
      status: "VERIFIED",
    },
    {
      brandName: "Vertex Dynamics",
      domain: "vertex.test",
      registrationId: "U12345MH2020PTC000009",
      status: "VERIFIED",
    },
    {
      brandName: "Helios Consulting",
      domain: "helios.test",
      registrationId: "U12345MH2020PTC000010",
      status: "VERIFIED",
    },
    {
      brandName: "Nova Fintech",
      domain: "nova.test",
      registrationId: "U12345MH2020PTC000011",
      status: "VERIFIED",
    },
    {
      brandName: "Apogee Solutions",
      domain: "apogee.test",
      registrationId: "U12345MH2020PTC000012",
      status: "VERIFIED",
    },
    {
      brandName: "Umbrella Corp",
      domain: "umbrella.test",
      registrationId: "U12345MH2020PTC000004",
      status: "PENDING",
    },
    {
      brandName: "Mirage Enterprises",
      domain: "mirage.test",
      registrationId: "U12345MH2020PTC000013",
      status: "PENDING",
    },
    {
      brandName: "Acme Careers Pvt Ltd",
      domain: "acme-careers.co",
      registrationId: "U12345MH2020PTC000005",
      status: "BLACKLISTED",
    },
    {
      brandName: "FastTrack Placements",
      domain: "fasttrack-jobs.co",
      registrationId: "U12345MH2020PTC000014",
      status: "BLACKLISTED",
    },
  ] as const;
  const companiesByDomain = new Map<string, string>();

  for (const company of companies) {
    const { domain, brandName, registrationId, status } = company;
    const result = await db.company.upsert({
      where: { registrationId },
      update: {},
      create: {
        brandName,
        registrationId,
        status,
        legalName: brandName,
        website: `https://${domain}`,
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
      where: { email },
      update: { isDemo: true },
      create: {
        name,
        email,
        role,
        passwordHash,
        isDemo: true,
        companyId,
        institutionId,
        ...(role === "CANDIDATE"
          ? {
              candidate: {
                create: { candidateCode: `CAND-NF00${++candidateCount}`, skills: ["TypeScript", "SQL"] },
              },
            }
          : {}),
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

type SeedCase = {
  subjectType: "DOMAIN" | "EMAIL" | "PHONE" | "UPI" | "DOCUMENT";
  subjectRef: string;
  category: "FEE_DEMAND" | "IMPERSONATION" | "FORGED_LETTER" | "FAKE_RECRUITER" | "OTHER";
  status: "SUBMITTED" | "UNDER_INVESTIGATION" | "AWAITING_RESPONSE" | "BLACKLISTED" | "DISMISSED";
  reason?: string;
  reports: string[];
};

/** Fictional fraud cases across every status, so the admin queue and public blacklist both have plenty to show. */
const seedCases: SeedCase[] = [
  // Published blacklist entries
  {
    subjectType: "DOMAIN",
    subjectRef: "acme-careers.co",
    category: "FEE_DEMAND",
    status: "BLACKLISTED",
    reason: "Lookalike of Acme Technologies’ domain used to demand a registration fee from candidates.",
    reports: ["An email from hr@acme-careers.co asked for a refundable training fee before joining."],
  },
  {
    subjectType: "DOMAIN",
    subjectRef: "fasttrack-jobs.co",
    category: "FEE_DEMAND",
    status: "BLACKLISTED",
    reason: "Placement agency charging ₹5,000 for guaranteed offers from companies it has no tie with.",
    reports: [
      "FastTrack said I must pay ₹5,000 to be placed at Globex.",
      "They sent a Globex offer that Globex says it never issued.",
    ],
  },
  {
    subjectType: "DOMAIN",
    subjectRef: "globex-hiring.in",
    category: "IMPERSONATION",
    status: "BLACKLISTED",
    reason: "Domain imitates Globex Systems and sends forged interview invitations.",
    reports: ["Got an interview invite from talent@globex-hiring.in asking for my Aadhaar and bank details."],
  },
  {
    subjectType: "EMAIL",
    subjectRef: "hr.pinnacle.software@gmail.com",
    category: "FAKE_RECRUITER",
    status: "BLACKLISTED",
    reason: "Free-mail address posing as Pinnacle Software HR to collect a laptop deposit.",
    reports: ["Asked to pay a ₹12,000 refundable laptop deposit to this Gmail address."],
  },
  {
    subjectType: "UPI",
    subjectRef: "verify.offer@paytm",
    category: "FEE_DEMAND",
    status: "BLACKLISTED",
    reason: "UPI handle collecting ‘offer verification’ fees from multiple candidates.",
    reports: [
      "Paid ₹1,999 to verify.offer@paytm for ‘document verification’.",
      "Same UPI ID was sent to my friend at Riverside.",
    ],
  },
  {
    subjectType: "PHONE",
    subjectRef: "+919800011122",
    category: "FAKE_RECRUITER",
    status: "BLACKLISTED",
    reason: "WhatsApp number running fake Zephyr Analytics interviews and charging a training fee.",
    reports: [
      "A WhatsApp ‘Zephyr recruiter’ on this number held a 5-minute interview then asked for ₹3,500.",
    ],
  },
  {
    subjectType: "DOCUMENT",
    subjectRef: "sha256:9f3c1b7e2a5d4f6c8b0e1a2d3c4b5a6f7e8d9c0b1a2f3e4d5c6b7a8f9e0d1c2b",
    category: "FORGED_LETTER",
    status: "BLACKLISTED",
    reason: "Template reused across forged Veridian Technologies offer letters.",
    reports: [
      "Offer letter from Veridian failed signature check.",
      "Same PDF layout with a different name reached a Summit student.",
    ],
  },
  {
    subjectType: "DOMAIN",
    subjectRef: "nova-fintech-careers.com",
    category: "IMPERSONATION",
    status: "BLACKLISTED",
    reason: "Lookalike of Nova Fintech used to run a fake onboarding portal that harvests PAN numbers.",
    reports: ["Onboarding portal at nova-fintech-careers.com asked for my PAN and net-banking login."],
  },
  {
    subjectType: "EMAIL",
    subjectRef: "offers@helios-consult.net",
    category: "FORGED_LETTER",
    status: "BLACKLISTED",
    reason: "Sends forged Helios Consulting offers with a ‘background check’ fee.",
    reports: ["Offer from offers@helios-consult.net demanded ₹4,200 for a background check."],
  },
  {
    subjectType: "UPI",
    subjectRef: "apogee.onboard@okaxis",
    category: "FEE_DEMAND",
    status: "BLACKLISTED",
    reason: "UPI handle collecting uniform and ID-card fees in Apogee Solutions’ name.",
    reports: ["Told to pay ₹800 for ID card and uniform to apogee.onboard@okaxis before day one."],
  },
  // Open cases
  {
    subjectType: "UPI",
    subjectRef: "careers.fee@ybl",
    category: "FEE_DEMAND",
    status: "SUBMITTED",
    reports: ["A WhatsApp recruiter asked me to pay ₹2,500 to careers.fee@ybl to confirm my interview slot."],
  },
  {
    subjectType: "PHONE",
    subjectRef: "+917700099988",
    category: "FAKE_RECRUITER",
    status: "SUBMITTED",
    reports: ["Caller claiming to be from Vertex Dynamics offered a job without any interview."],
  },
  {
    subjectType: "EMAIL",
    subjectRef: "recruit.initech@outlook.com",
    category: "IMPERSONATION",
    status: "SUBMITTED",
    reports: ["Outlook address signs as Initech Labs HR and asks for a resume plus ₹1,000 ‘processing’."],
  },
  {
    subjectType: "DOMAIN",
    subjectRef: "zephyr-analytics.org",
    category: "IMPERSONATION",
    status: "UNDER_INVESTIGATION",
    reports: [
      "zephyr-analytics.org has a careers page copying Zephyr’s real site.",
      "Received an offer from this domain for a role Zephyr never posted.",
    ],
  },
  {
    subjectType: "DOCUMENT",
    subjectRef: "sha256:1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f809",
    category: "FORGED_LETTER",
    status: "UNDER_INVESTIGATION",
    reports: ["Acme offer letter has an odd salary table and no verify link."],
  },
  {
    subjectType: "UPI",
    subjectRef: "hr.desk@ibl",
    category: "FEE_DEMAND",
    status: "UNDER_INVESTIGATION",
    reports: ["Asked to pay ₹1,500 to hr.desk@ibl for an ‘aptitude test fee’."],
  },
  {
    subjectType: "EMAIL",
    subjectRef: "jobs@mirage.test",
    category: "OTHER",
    status: "AWAITING_RESPONSE",
    reports: [
      "Mirage Enterprises sent an offer then went silent; their domain is still pending verification.",
    ],
  },
  {
    subjectType: "PHONE",
    subjectRef: "+918899001122",
    category: "FAKE_RECRUITER",
    status: "AWAITING_RESPONSE",
    reports: ["Telegram contact on this number shares ‘Helios’ job links that lead to a fee form."],
  },
  {
    subjectType: "EMAIL",
    subjectRef: "campus@globex.test",
    category: "OTHER",
    status: "DISMISSED",
    reason: "Address is on Globex Systems’ official domain; the campus drive was genuine.",
    reports: ["Unsure whether this campus drive email is real."],
  },
  {
    subjectType: "DOMAIN",
    subjectRef: "careers.acme.test",
    category: "IMPERSONATION",
    status: "DISMISSED",
    reason: "Subdomain of Acme Technologies’ verified domain; report was a false alarm.",
    reports: ["Is careers.acme.test a real Acme site?"],
  },
];

/** Seeds each fictional case once, keyed by its subject, so re-running the seed only adds what is missing. */
async function seedInvestigations(candidate: User) {
  const reporters = await db.user.findMany({
    where: { role: "CANDIDATE", email: { endsWith: "@student.test" } },
    select: { id: true },
    orderBy: { email: "asc" },
  });
  const admins = await Promise.all(
    ["admin1@offertrust.test", "admin2@offertrust.test", "admin3@offertrust.test"].map((email) =>
      db.user.findUniqueOrThrow({ where: { email }, select: { id: true } }),
    ),
  );
  const reporterIds = [candidate.id, ...reporters.map(({ id }) => id).filter((id) => id !== candidate.id)];
  const now = Date.now();
  let reportIndex = 0;

  for (const [caseIndex, seedItem] of seedCases.entries()) {
    // Store identifiers in the same normalized form the report form and blacklist lookup use.
    const subjectRef =
      normalizeIdentifier(seedItem.subjectType, seedItem.subjectRef.replace(/^sha256:/, "")) ??
      seedItem.subjectRef;
    const item = { ...seedItem, subjectRef };
    const exists = await db.investigation.findFirst({
      where: { subjectType: item.subjectType, subjectRef: item.subjectRef },
      select: { id: true },
    });
    if (exists) {
      reportIndex += item.reports.length;
      continue;
    }
    const openedAt = new Date(now - (60 - caseIndex * 2) * day);
    const decided = item.status === "BLACKLISTED" || item.status === "DISMISSED";
    const started = item.status !== "SUBMITTED";
    const [firstAdmin, secondAdmin] = [
      admins[caseIndex % admins.length],
      admins[(caseIndex + 1) % admins.length],
    ];
    const reports = item.reports.map((description) => {
      const reporterId = reporterIds[reportIndex++ % reporterIds.length];
      return {
        reporterId,
        category: item.category,
        description: `Fictional demo report: ${description}`,
        createdAt: openedAt,
      };
    });

    await db.$transaction(
      async (transaction) => {
        const investigation = await transaction.investigation.create({
          data: {
            subjectType: item.subjectType,
            subjectRef: item.subjectRef,
            subjectLabel: seedItem.subjectRef,
            status: item.status,
            createdAt: openedAt,
            assignedAdminId: started ? firstAdmin.id : null,
            responseDueAt: item.status === "AWAITING_RESPONSE" ? new Date(now + 7 * day) : null,
            responseSkipReason:
              item.status === "BLACKLISTED"
                ? "External identifier with no OfferTrust account to notify."
                : null,
            decisionReason: decided ? item.reason : null,
            decidedAt: decided ? new Date(openedAt.getTime() + 5 * day) : null,
            reports: { create: reports },
            ...(item.status === "BLACKLISTED"
              ? {
                  approvals: {
                    create: [
                      { adminId: firstAdmin.id, reason: item.reason! },
                      {
                        adminId: secondAdmin.id,
                        reason:
                          "Independently confirmed the evidence and that the identifier is not official.",
                      },
                    ],
                  },
                  entry: {
                    create: {
                      subjectType: item.subjectType,
                      subjectRef: item.subjectRef,
                      publicLabel: publicLabel(item.subjectType, item.subjectRef),
                      category: item.category,
                      reason: item.reason!,
                      reviewAt: new Date(now + 365 * day),
                    },
                  },
                }
              : {}),
          },
        });
        const actions = ["CASE_OPENED"];
        if (started) actions.push("INVESTIGATION_STARTED");
        if (item.status === "AWAITING_RESPONSE") actions.push("RESPONSE_REQUESTED");
        if (item.status === "BLACKLISTED")
          actions.push("RESPONSE_NOT_APPLICABLE", "BLACKLIST_APPROVED", "BLACKLIST_APPROVED", "BLACKLISTED");
        if (item.status === "DISMISSED") actions.push("CASE_DISMISSED");
        for (const action of actions) {
          await appendAudit(transaction, {
            actorId: null,
            entityType: "INVESTIGATION",
            entityId: investigation.id,
            action,
            metadata: { seeded: "true" },
          });
        }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30_000 },
    );
  }
}

async function seedRejectedOffer(recruiter: User, candidate: User, company: Company) {
  const offerCode = "OT-2026-SCAM23";
  if (await db.offer.findUnique({ where: { offerCode }, select: { id: true } })) return;
  const lines = demoSamples["fee-demand-acme.pdf"];
  const text = ["OFFERTRUST DEMO - FICTIONAL TEST DOCUMENT", ...lines].join("\n");
  const bytes = await demoPdf(lines);
  const risk = summarizeRisk(
    reviewRules({
      text,
      fields: extractOfferFields(text),
      company,
      blacklistedDomains: ["acme-careers.co"],
      hrEmails: [],
      edited: false,
    }),
  );
  await db.offer.create({
    data: {
      offerCode,
      companyId: company.id,
      candidateId: candidate.id,
      candidateEmail: candidate.email,
      candidateName: candidate.name,
      role: "Graduate Operations Associate",
      location: "Pune",
      ctc: 1_400_000,
      fixed: 1_200_000,
      variable: 200_000,
      joiningDate: new Date("2027-04-15"),
      expiresAt: new Date("2027-03-15"),
      source: "UPLOADED_BY_CANDIDATE",
      verificationStatus: "REJECTED",
      documentSha256: sha256(bytes),
      documentBytes: encryptBytes(bytes, `offer:${offerCode}`),
      documentSketch: templateSketch(text, [company.brandName, company.legalName]),
      fraudScore: risk.score,
      fraudSignals: risk.signals,
      reviewRequest: {
        create: {
          status: "DENIED",
          decidedById: recruiter.id,
          decidedAt: new Date(),
          decisionNote: "Fictional reference letter for the fraud checks demo.",
        },
      },
      fraudCase: { create: { reason: "Seeded example denied by the named company" } },
    },
  });
}

async function seedAuditSnapshots() {
  await db.$transaction(
    async (transaction) => {
      const [offers, events] = await Promise.all([
        transaction.offer.findMany({
          orderBy: { createdAt: "asc" },
          select: { id: true, offerCode: true, verificationStatus: true, offerStatus: true },
        }),
        transaction.auditEvent.findMany({
          where: { entityType: "OFFER" },
          select: { entityId: true },
          distinct: ["entityId"],
        }),
      ]);
      const recorded = new Set(events.map(({ entityId }) => entityId));
      for (const offer of offers) {
        if (recorded.has(offer.id)) continue;
        await appendAudit(transaction, {
          actorId: null,
          entityType: "OFFER",
          entityId: offer.id,
          action: "OFFER_SNAPSHOT",
          metadata: {
            code: offer.offerCode,
            verification: offer.verificationStatus,
            status: offer.offerStatus,
          },
        });
      }
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30_000 },
  );
}

/**
 * Fictional graduating cohort with signed offers, so insights and the coordinator dashboard have enough people to
 * clear the five-contributor threshold. Initech stays below it on purpose to show that small employers are not named.
 */
async function seedCohort(passwordHash: string) {
  // Idempotent per record: each student is upserted by email and each offer is skipped if its code exists,
  // so a run interrupted halfway is completed by the next run instead of being skipped as "already seeded".
  const institutions = await db.institution.findMany({ select: { id: true, domain: true } });
  const institution = (domain: string) => institutions.find((row) => row.domain === domain)!.id;
  const issuers = await Promise.all(
    [
      "priya.hr@acme.test",
      "hr@globex.test",
      "hr@initech.test",
      "hr@veridian.test",
      "hr@pinnacle.test",
      "hr@zephyr.test",
    ].map((email) => db.user.findUniqueOrThrow({ where: { email }, include: { company: true } })),
  );
  const [acme, globex, initech, veridian, pinnacle, zephyr] = issuers;
  const plans = [
    { issuer: acme, role: "Software Development Engineer", location: "Pune", base: 1_400_000, step: 50_000 },
    { issuer: globex, role: "Data Analyst", location: "Bengaluru", base: 800_000, step: 60_000 },
    { issuer: initech, role: "Graduate Operations Associate", location: "Pune", base: 520_000, step: 40_000 },
    { issuer: veridian, role: "Frontend Engineer", location: "Hyderabad", base: 1_100_000, step: 45_000 },
    { issuer: pinnacle, role: "Backend Developer", location: "Delhi", base: 1_250_000, step: 55_000 },
    { issuer: zephyr, role: "Data Scientist", location: "Chennai", base: 1_350_000, step: 70_000 },
  ];
  const first = [
    "Aarav",
    "Diya",
    "Kabir",
    "Meera",
    "Ishaan",
    "Sara",
    "Vihaan",
    "Anika",
    "Reyansh",
    "Tara",
    "Arjun",
    "Nisha",
    "Dev",
    "Pooja",
    "Rohan",
    "Zoya",
    "Yash",
    "Kavya",
    "Neel",
    "Riya",
    "Omkar",
    "Sneha",
    "Farhan",
    "Leela",
    "Akash",
    "Puja",
    "Saurabh",
    "Ritika",
    "Vinay",
    "Swapna",
    "Kshitij",
    "Bhavna",
  ];
  const now = Date.now();
  for (let index = 1; index <= first.length; index++) {
    const northfield = index <= 16;
    const email = `student${String(index).padStart(2, "0")}@${northfield ? "northfield" : "riverside"}.test`;
    // The candidate profile is created in the same statement as the user, so neither exists without the other.
    const user = await db.user.upsert({
      where: { email },
      update: { isDemo: true },
      create: {
        name: `${first[index - 1]} ${northfield ? "N." : "R."}`,
        passwordHash,
        role: "CANDIDATE",
        isDemo: true,
        email,
        institutionId: institution(northfield ? "northfield.test" : "riverside.test"),
        candidate: {
          create: {
            candidateCode: `CAND-${northfield ? "NF" : "RV"}${100 + index}`,
            skills: ["SQL"],
            shareWithPlacementCell: index !== 5 && index !== 13,
            contributeToInsights: index % 4 !== 0,
          },
        },
      },
    });
    // Spread offers across all 6 plans, weighted toward the first 3
    const planIndex =
      index <= 10 ? 0 : index <= 18 ? 1 : index <= 22 ? 2 : index <= 26 ? 3 : index <= 30 ? 4 : 5;
    const plan = plans[planIndex];
    const offers = [{ plan, ctc: plan.base + ((index * 37) % 9) * plan.step }];
    // Two analysts also hold an engineering offer they declined
    if (index === 11 || index === 12) offers.push({ plan: plans[0], ctc: plans[0].base + index * 20_000 });
    for (const [offerIndex, offer] of offers.entries()) {
      const company = offer.plan.issuer.company!;
      const status =
        offerIndex === 1
          ? "DECLINED"
          : index === 7
            ? "WITHDRAWN"
            : index % 5 === 0
              ? "JOINED"
              : index % 3 === 0 || index % 4 === 1
                ? "ACCEPTED"
                : index % 7 === 0
                  ? "DECLINED"
                  : "OFFERED";
      const offerCode = `OT-2026-C${String(index).padStart(2, "0")}${offerIndex ? "B" : "A"}`;
      if (await db.offer.findUnique({ where: { offerCode }, select: { id: true } })) continue;
      const createdAt = new Date(now - (100 - index * 3 - offerIndex) * day);
      const fixed = Math.round((offer.ctc * 0.88) / 10_000) * 10_000;
      const fields: SignedFields = {
        offerCode,
        companyId: company.id,
        issuedById: offer.plan.issuer.id,
        candidateEmail: user.email,
        candidateName: user.name,
        role: offer.plan.role,
        location: offer.plan.location,
        ctc: offer.ctc,
        fixed,
        variable: offer.ctc - fixed,
        joiningBonus: 0,
        currency: "INR",
        createdAt,
        joiningDate: new Date(now + 60 * day),
        expiresAt: new Date(now + 30 * day),
        documentSha256: null,
      };
      const pdf = await createOfferPdf(fields, company, process.env.APP_URL ?? "http://localhost:3000");
      fields.documentSha256 = sha256(pdf);
      await db.offer.create({
        data: {
          ...fields,
          candidateId: user.id,
          verificationStatus: "VERIFIED",
          offerStatus: status,
          withdrawnBy: status === "WITHDRAWN" ? "COMPANY" : null,
          statusReason: status === "WITHDRAWN" ? "Fictional demo: role closed after budget review." : null,
          signature: signOffer(fields, {
            registrationId: company.registrationId,
            privateKeyEnc: company.privateKeyEnc!,
          }),
          documentBytes: encryptBytes(pdf, `offer:${fields.offerCode}`),
        },
      });
    }
  }
}

async function seedSignedOffer(
  recruiter: { id: string },
  candidate: { id: string; name: string; email: string },
  company: { id: string; brandName: string; registrationId: string; neverChargesFees: boolean },
  privateKeyEnc: Uint8Array,
) {
  const offerCode = "OT-2026-ACME23";
  if (await db.offer.findUnique({ where: { offerCode }, select: { id: true } })) return;
  const now = new Date();
  const fields: SignedFields = {
    offerCode,
    companyId: company.id,
    issuedById: recruiter.id,
    candidateEmail: candidate.email,
    candidateName: candidate.name,
    role: "Software Development Engineer",
    location: "Pune",
    ctc: 1_600_000,
    fixed: 1_400_000,
    variable: 200_000,
    joiningBonus: 0,
    currency: "INR",
    createdAt: now,
    joiningDate: new Date(now.getTime() + 90 * day),
    expiresAt: new Date(now.getTime() + 21 * day),
    documentSha256: null,
  };
  const pdf = await createOfferPdf(fields, company, process.env.APP_URL ?? "http://localhost:3000");
  fields.documentSha256 = sha256(pdf);
  await db.offer.create({
    data: {
      ...fields,
      candidateId: candidate.id,
      verificationStatus: "VERIFIED",
      signature: signOffer(fields, { registrationId: company.registrationId, privateKeyEnc }),
      documentBytes: encryptBytes(pdf, `offer:${offerCode}`),
    },
  });
}

seed()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
