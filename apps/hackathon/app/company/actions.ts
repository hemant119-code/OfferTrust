"use server";

import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/access";
import { sha256 } from "@/lib/crypto";
import { db } from "@/lib/db";
import { isPrismaError, UNIQUE_VIOLATION, RECORD_NOT_FOUND, WRITE_CONFLICT } from "@/lib/prisma-errors";
import { serializableTransaction } from "@/lib/transactions";
import { organizationChecks, organizationDetails } from "@/lib/organizations";
import { allowRequest } from "@/lib/rate-limit";
import { minute, day } from "@/lib/time";
import { appOrigin } from "@/lib/config";

/**
 * Company admin without a company. Creates a PENDING company whose domain matches the admin's email and links
 * the admin in one transaction; the companyId: null guard stops a second registration from a parallel request.
 */
export async function registerCompany(form: FormData) {
  const user = await requireUser("COMPANY_ADMIN");
  if (user.companyId) redirect("/company");
  const parsed = organizationDetails.safeParse(Object.fromEntries(form));
  if (!parsed.success || !organizationChecks(parsed.data, user.email).domain)
    redirect("/company?error=details");
  try {
    await serializableTransaction(async (transaction) => {
      const company = await transaction.company.create({ data: parsed.data });
      await transaction.user.update({
        where: { id: user.id, role: "COMPANY_ADMIN", companyId: null },
        data: { companyId: company.id },
      });
    });
  } catch (error) {
    if (isPrismaError(error, UNIQUE_VIOLATION, RECORD_NOT_FOUND, WRITE_CONFLICT)) {
      redirect("/company?error=duplicate");
    }
    throw error;
  }
  redirect("/company");
}

export type InviteState = { error?: string; url?: string };

/**
 * Company admin of a verified company, rate limited to 10 per minute. Issues a 24-hour invite link for an
 * official-domain email. Only the SHA-256 of the token is stored, and re-inviting replaces the old token.
 */
export async function inviteRecruiter(_state: InviteState, form: FormData): Promise<InviteState> {
  const user = await requireUser("COMPANY_ADMIN");
  const email = z
    .email()
    .max(254)
    .safeParse(String(form.get("email") ?? "").toLowerCase());
  if (!email.success || !user.companyId) return { error: "Enter a recruiter’s company email address." };
  if (!allowRequest(`invite:${user.id}`, 10, minute)) return { error: "Try again in a minute." };
  // Checked before any token is stored, so a misconfigured server never hands out a localhost link.
  let origin: string;
  try {
    origin = appOrigin();
  } catch {
    return { error: "Invitations are unavailable until the site address (APP_URL) is configured." };
  }
  const company = await db.company.findFirst({
    where: { id: user.companyId, status: "VERIFIED", officialDomains: { has: email.data.split("@")[1] } },
    select: { id: true },
  });
  if (!company) return { error: "Use an official email domain belonging to your verified organization." };
  if (await db.user.findUnique({ where: { email: email.data }, select: { id: true } })) {
    return { error: "An account already exists for that email." };
  }
  const token = randomBytes(32).toString("base64url");
  const invite = {
    tokenHash: sha256(Buffer.from(token)),
    expiresAt: new Date(Date.now() + day),
    claimedAt: null,
  };
  await db.recruiterInvite.upsert({
    where: { companyId_email: { companyId: company.id, email: email.data } },
    update: invite,
    create: { ...invite, companyId: company.id, email: email.data },
  });
  return { url: new URL(`/invite/${token}`, origin).toString() };
}
