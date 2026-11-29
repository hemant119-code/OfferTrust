import "server-only";
import type { Prisma } from "@prisma/client";

/**
 * Re-checks inside the transaction that the viewer is a non-blacklisted HR user of a verified
 * company whose official domains include the viewer's email domain. Returns null otherwise.
 */
export async function verifiedRecruiter(
  transaction: Prisma.TransactionClient,
  viewer: { id: string; email: string; companyId: string | null },
) {
  if (!viewer.companyId) return null;
  return transaction.user.findFirst({
    where: {
      id: viewer.id,
      companyId: viewer.companyId,
      role: "HR",
      isBlacklisted: false,
      company: { status: "VERIFIED", officialDomains: { has: viewer.email.split("@")[1] } },
    },
    select: { id: true },
  });
}
