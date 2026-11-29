import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { makeCompanyKeys, makeOfferCode } from "@/lib/crypto";

if (!process.env.DATABASE_URL) throw new Error("Integration tests need DATABASE_URL (a disposable database)");
process.env.DOCUMENT_ENCRYPTION_KEY ??= "ab".repeat(32);

/** Short random suffix so every test creates its own rows and never collides with seeded data. */
export const unique = () => randomBytes(5).toString("hex");

export async function createCompany(status: "VERIFIED" | "BLACKLISTED" | "PENDING" = "VERIFIED") {
  const id = unique();
  const registrationId = `U${id.toUpperCase()}TEST`;
  return db.company.create({
    data: {
      brandName: `Fixture ${id}`,
      legalName: `Fixture ${id} Pvt Ltd`,
      website: `https://fixture-${id}.test`,
      registrationId,
      officialDomains: [`fixture-${id}.test`],
      status,
      ...(status === "VERIFIED" ? { ...makeCompanyKeys(registrationId), verifiedAt: new Date() } : {}),
    },
  });
}

export async function createCandidate(options: { contributeToInsights?: boolean } = {}) {
  const id = unique();
  return db.user.create({
    data: {
      name: `Candidate ${id}`,
      email: `candidate-${id}@fixture.test`,
      passwordHash: "x",
      role: "CANDIDATE",
      candidate: {
        create: {
          candidateCode: `CAND-${id.toUpperCase()}`,
          contributeToInsights: options.contributeToInsights ?? false,
        },
      },
    },
  });
}

export async function createOffer(input: {
  companyId: string;
  candidateId: string;
  role?: string;
  ctc?: number;
  offerStatus?: "OFFERED" | "ACCEPTED";
}) {
  const ctc = input.ctc ?? 1_000_000;
  return db.offer.create({
    data: {
      offerCode: makeOfferCode(),
      companyId: input.companyId,
      candidateId: input.candidateId,
      candidateEmail: `${unique()}@fixture.test`,
      candidateName: "Fixture Candidate",
      role: input.role ?? "Fixture Engineer",
      location: "Pune",
      ctc,
      fixed: ctc,
      variable: 0,
      joiningDate: new Date(Date.now() + 90 * 86_400_000),
      expiresAt: new Date(Date.now() + 30 * 86_400_000),
      verificationStatus: "VERIFIED",
      offerStatus: input.offerStatus ?? "OFFERED",
    },
  });
}
