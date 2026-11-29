import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { publishedMedian, type Contribution } from "@/lib/insights";

/**
 * The only compensation rows any public surface may read: verified offers from verified employers whose
 * candidates opted in to aggregate insights. Withdrawing consent removes a person's rows on the next read.
 * `where` can narrow the set further (for example to one role) so the database does the filtering.
 */
export async function loadContributions(where: Prisma.OfferWhereInput = {}): Promise<Contribution[]> {
  const rows = await db.offer.findMany({
    where: {
      ...where,
      verificationStatus: "VERIFIED",
      candidateId: { not: null },
      ctc: { gt: 0 },
      company: { status: "VERIFIED" },
      candidate: { candidate: { contributeToInsights: true } },
    },
    select: {
      candidateId: true,
      role: true,
      location: true,
      ctc: true,
      createdAt: true,
      company: { select: { brandName: true } },
    },
  });
  return rows.map(({ candidateId, company, role, location, ctc, createdAt }) => ({
    candidateId: candidateId!,
    company: company.brandName,
    role: role.trim(),
    location: location.trim(),
    ctc,
    createdAt,
  }));
}

/**
 * Published median CTC for a role, used as the comparison in public letter checks. Undefined when fewer
 * than five opted-in people share that role, in which case the rules fall back to a fixed ceiling.
 */
export async function roleBenchmark(role: string | undefined) {
  if (!role?.trim()) return undefined;
  const rows = await loadContributions({ role: { equals: role.trim(), mode: "insensitive" } });
  return publishedMedian(rows, "role", role);
}
