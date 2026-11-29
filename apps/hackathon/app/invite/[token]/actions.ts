"use server";

import { hash } from "bcryptjs";
import { redirect } from "next/navigation";
import { z } from "zod";
import { sha256 } from "@/lib/crypto";
import { db } from "@/lib/db";
import { isPrismaError, UNIQUE_VIOLATION, WRITE_CONFLICT } from "@/lib/prisma-errors";
import { serializableTransaction } from "@/lib/transactions";
import { allowRequest } from "@/lib/rate-limit";
import { minute } from "@/lib/time";

const recruiter = z.object({
  name: z.string().trim().min(2).max(100),
  password: z
    .string()
    .min(10)
    .refine((password) => Buffer.byteLength(password, "utf8") <= 72),
});

/**
 * Public, rate limited per token. Looks the invite up by the token's SHA-256 and creates the HR account in a
 * serializable transaction that marks the invite claimed, so each token works once and only before it expires.
 */
export async function claimInvitation(token: string, form: FormData) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) redirect("/login");
  const errorPath = `/invite/${token}?error=1`;
  const parsed = recruiter.safeParse(Object.fromEntries(form));
  const tokenHash = sha256(Buffer.from(token));
  if (!parsed.success || !allowRequest(`claim:${tokenHash}`, 8, minute)) redirect(errorPath);
  const invite = await db.recruiterInvite.findUnique({
    where: { tokenHash },
    select: { id: true, email: true, companyId: true, claimedAt: true, expiresAt: true },
  });
  if (!invite || invite.claimedAt || invite.expiresAt <= new Date()) redirect(errorPath);
  const passwordHash = await hash(parsed.data.password, 12);
  try {
    const claimed = await serializableTransaction(async (transaction) => {
      const now = new Date();
      const booked = await transaction.recruiterInvite.updateMany({
        where: {
          id: invite.id,
          tokenHash,
          claimedAt: null,
          expiresAt: { gt: now },
          company: { status: "VERIFIED", officialDomains: { has: invite.email.split("@")[1] } },
        },
        data: { claimedAt: now },
      });
      if (!booked.count) return false;
      await transaction.user.create({
        data: {
          name: parsed.data.name,
          email: invite.email,
          companyId: invite.companyId,
          passwordHash,
          role: "HR",
        },
      });
      return true;
    });
    if (claimed) redirect("/login");
  } catch (error) {
    if (!isPrismaError(error, UNIQUE_VIOLATION, WRITE_CONFLICT)) throw error;
  }
  redirect(errorPath);
}
