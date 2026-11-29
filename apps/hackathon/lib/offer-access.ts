import type { Role } from "@prisma/client";

export function canReadOfferDocument(
  user: { id: string; role: Role; companyId: string | null },
  offer: { candidateId: string | null; companyId: string },
) {
  if (user.role === "ADMIN") return true;
  if (user.role === "CANDIDATE") return user.id === offer.candidateId;
  return (user.role === "HR" || user.role === "COMPANY_ADMIN") && user.companyId === offer.companyId;
}
