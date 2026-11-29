"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/access";
import { encryptBytes, makeOfferCode, sha256, signOffer, type SignedFields } from "@/lib/crypto";
import { db } from "@/lib/db";
import { createOfferPdf } from "@/lib/offer-pdf";
import { appendAudit } from "@/lib/audit-ledger";
import { canWithdrawCompanyOffer } from "@/lib/offer-status";

const amount = z.coerce.number().int().min(0).max(500_000_000);
const issuance = z.object({
  candidateEmail: z
    .email()
    .max(254)
    .transform((email) => email.toLowerCase()),
  candidateName: z.string().trim().min(2).max(100),
  role: z.string().trim().min(2).max(100),
  location: z.string().trim().min(2).max(85),
  ctc: amount.positive(),
  fixed: amount,
  variable: amount,
  joiningBonus: amount,
  joiningDate: z.iso.date(),
  expiresAt: z.iso.date(),
});

/**
 * HR only. Re-checks inside a serializable transaction that the issuer is a non-blacklisted recruiter of a verified
 * company on an official domain, then generates the PDF, signs the offer with the company key and audits it.
 */
export async function issueOffer(form: FormData) {
  const user = await requireUser("HR");
  if (!user.companyId) redirect("/hr?error=company");
  const companyId = user.companyId;
  const parsed = issuance.safeParse(Object.fromEntries(form));
  if (!parsed.success) redirect("/hr?error=details");
  const { joiningDate, expiresAt, ...data } = parsed.data;
  const createdAt = new Date();
  const joining = new Date(joiningDate);
  const expiry = new Date(`${expiresAt}T23:59:59.999Z`);
  if (
    expiry <= createdAt ||
    joining <= createdAt ||
    expiry >= joining ||
    Math.abs(data.fixed + data.variable - data.ctc) > data.ctc * 0.02
  ) {
    redirect("/hr?error=details");
  }
  const offerCode = makeOfferCode();
  let created = false;
  try {
    created = await db.$transaction(
      async (transaction) => {
        const issuer = await transaction.user.findUnique({
          where: { id: user.id },
          include: { company: true },
        });
        const company = issuer?.company;
        if (
          !issuer ||
          issuer.role !== "HR" ||
          issuer.isBlacklisted ||
          !company ||
          company.id !== companyId ||
          company.status !== "VERIFIED" ||
          !company.privateKeyEnc ||
          !company.officialDomains.includes(issuer.email.split("@")[1])
        )
          return false;

        const candidate = await transaction.user.findFirst({
          where: { email: data.candidateEmail, role: "CANDIDATE" },
          select: { id: true },
        });
        const fields: SignedFields = {
          ...data,
          offerCode,
          companyId,
          issuedById: issuer.id,
          createdAt,
          joiningDate: joining,
          expiresAt: expiry,
          currency: "INR",
          documentSha256: null,
        };
        const origin = process.env.APP_URL ?? "http://localhost:3000";
        const pdf = await createOfferPdf(fields, company, origin);
        // The PDF hash is added before signing, so the signature also covers the exact document bytes.
        fields.documentSha256 = sha256(pdf);
        const offer = await transaction.offer.create({
          data: {
            ...fields,
            candidateId: candidate?.id,
            verificationStatus: "VERIFIED",
            signature: signOffer(fields, { ...company, privateKeyEnc: company.privateKeyEnc }),
            documentBytes: encryptBytes(pdf, `offer:${offerCode}`),
          },
          select: { id: true },
        });
        await appendAudit(transaction, {
          actorId: issuer.id,
          entityType: "OFFER",
          entityId: offer.id,
          action: "SIGNED_OFFER_ISSUED",
          metadata: { code: offerCode, verification: "VERIFIED" },
        });
        return true;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      redirect("/hr?error=retry");
    }
    throw error;
  }
  if (!created) redirect("/hr?error=company");
  revalidatePath("/hr");
  revalidatePath("/candidate");
  redirect(`/hr?issued=${offerCode}`);
}

/**
 * HR only, for offers this recruiter issued. Requires a reason and a withdrawable status, and the update is
 * guarded on the status read earlier so a concurrent change wins cleanly.
 */
export async function withdrawCompanyOffer(code: string, form: FormData) {
  const user = await requireUser("HR");
  const reason = z.string().trim().min(3).max(500).safeParse(form.get("reason"));
  if (!user.companyId || !reason.success) redirect("/hr?withdrawError=1");
  const companyId = user.companyId;
  try {
    const changed = await db.$transaction(
      async (transaction) => {
        const offer = await transaction.offer.findFirst({
          where: {
            offerCode: code,
            companyId,
            issuedById: user.id,
            source: "ISSUED_BY_COMPANY",
            company: { status: "VERIFIED", officialDomains: { has: user.email.split("@")[1] } },
            issuedBy: { role: "HR", companyId, isBlacklisted: false },
          },
          select: { id: true, offerStatus: true },
        });
        if (!offer || !canWithdrawCompanyOffer(offer.offerStatus)) return false;
        const write = await transaction.offer.updateMany({
          where: { id: offer.id, companyId, issuedById: user.id, offerStatus: offer.offerStatus },
          data: { offerStatus: "WITHDRAWN", withdrawnBy: "COMPANY", statusReason: reason.data },
        });
        if (!write.count) return false;
        await appendAudit(transaction, {
          actorId: user.id,
          entityType: "OFFER",
          entityId: offer.id,
          action: "STATUS_CHANGED",
          metadata: { from: offer.offerStatus, to: "WITHDRAWN", by: "COMPANY", reason: reason.data },
        });
        return true;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    if (!changed) redirect("/hr?withdrawError=1");
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034")
      redirect("/hr?withdrawError=1");
    throw error;
  }
  redirect("/hr?withdrawn=1");
}
