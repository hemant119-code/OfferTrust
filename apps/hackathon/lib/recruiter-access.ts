import "server-only";
import type { Prisma } from "@prisma/client";

export async function verifiedRecruiter(
  transaction: Prisma.TransactionClient, viewer: { id: string; email: string; companyId: string | null },
) {
  if (!viewer.companyId) return null;
  return transaction.user.findFirst({
    where: {
      id: viewer.id, companyId: viewer.companyId, role: "HR", isBlacklisted: false,
      company: { status: "VERIFIED", officialDomains: { has: viewer.email.split("@")[1] } },
    },
    select: { id: true },
  });
}
