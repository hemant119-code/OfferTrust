"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/access";
import { db } from "@/lib/db";
import { makeCompanyKeys } from "@/lib/crypto";
import { organizationChecks } from "@/lib/organizations";

/**
 * Admin only. Approves or rejects a PENDING company. Approval requires a company admin whose email
 * passes the registration ID and domain checks, and generates the company's Ed25519 signing keys.
 */
export async function reviewCompany(id: string, decision: string) {
  const admin = await requireUser("ADMIN");
  const data = z
    .object({ id: z.cuid(), decision: z.enum(["approve", "reject"]) })
    .safeParse({ id, decision });
  if (!data.success) redirect("/admin?error=1");
  const company = await db.company.findFirst({
    where: { id: data.data.id, status: "PENDING" },
    select: {
      id: true,
      registrationId: true,
      website: true,
      officialDomains: true,
      members: { where: { role: "COMPANY_ADMIN" }, select: { email: true } },
    },
  });
  if (!company) redirect("/admin?error=1");
  const eligible = company.members.some(({ email }) => {
    const checks = organizationChecks(company, email);
    return checks.registrationId && checks.domain;
  });
  if (data.data.decision === "approve" && !eligible) redirect("/admin?error=1");
  await db.company.updateMany({
    where: { id: company.id, status: "PENDING" },
    data:
      data.data.decision === "reject"
        ? { status: "REJECTED" }
        : {
            ...makeCompanyKeys(company.registrationId),
            status: "VERIFIED",
            verifiedById: admin.id,
            verifiedAt: new Date(),
          },
  });
  redirect("/admin");
}
