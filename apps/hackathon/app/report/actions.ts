"use server";

import { Prisma } from "@prisma/client";
import { headers } from "next/headers";
import { z } from "zod";
import { auth } from "@/auth";
import { offerCodePattern } from "@/lib/crypto";
import { db } from "@/lib/db";
import { fileReport } from "@/lib/investigations";
import { externalSubjects, isSubject, normalizeIdentifier } from "@/lib/investigation-rules";
import { allowRequest } from "@/lib/rate-limit";

export type ReportState = { error?: string; filed?: { grouped: boolean; signedIn: boolean } };

const input = z.object({
  subjectType: z.enum(["COMPANY", "RECRUITER", "CANDIDATE", "DOMAIN", "EMAIL", "PHONE", "UPI", "DOCUMENT"]),
  identifier: z.string().trim().max(254),
  companyId: z.string().trim().max(40),
  category: z.enum(["FEE_DEMAND", "IMPERSONATION", "FORGED_LETTER", "FAKE_RECRUITER", "OTHER"]),
  description: z.string().trim().min(20, "Describe what happened in at least 20 characters.").max(2000),
  offerCode: z.string().trim().toUpperCase().max(20),
  reporterEmail: z.string().trim().toLowerCase().max(254),
});

/**
 * Public or signed-in, rate limited to 6 per 10 minutes per user or IP. Resolves the reported subject to a stable
 * reference, blocks self-reports, and joins any open investigation on the same subject instead of opening a new one.
 */
export async function submitReport(_previous: ReportState, form: FormData): Promise<ReportState> {
  const parsed = input.safeParse(
    Object.fromEntries(
      ["subjectType", "identifier", "companyId", "category", "description", "offerCode", "reporterEmail"].map(
        (key) => [key, form.get(key) ?? ""],
      ),
    ),
  );
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the report details." };
  const data = parsed.data;
  const session = await auth();
  const reporter = session?.user.id
    ? await db.user.findUnique({
        where: { id: session.user.id },
        select: { id: true, role: true, companyId: true },
      })
    : null;
  const source = (await headers()).get("x-vercel-forwarded-for") ?? "local";
  if (!allowRequest(`report:${reporter?.id ?? source}`, 6, 10 * 60_000))
    return { error: "Too many reports. Try again later." };
  if (!reporter && !z.email().safeParse(data.reporterEmail).success) {
    return { error: "Enter an email address so the investigating team can reach you." };
  }

  const offer = data.offerCode
    ? offerCodePattern.test(data.offerCode)
      ? await db.offer.findUnique({
          where: { offerCode: data.offerCode },
          select: { id: true, documentSha256: true },
        })
      : null
    : null;
  if (data.offerCode && !offer) return { error: "No offer matches that OfferTrust ID." };

  let subject: { subjectRef: string; subjectLabel: string } | null = null;
  switch (data.subjectType) {
    case "COMPANY": {
      const company = z.cuid().safeParse(data.companyId).success
        ? await db.company.findUnique({
            where: { id: data.companyId },
            select: { id: true, brandName: true },
          })
        : null;
      subject = company && { subjectRef: company.id, subjectLabel: company.brandName };
      if (!subject) return { error: "Choose the company you are reporting." };
      break;
    }
    case "RECRUITER":
    case "CANDIDATE": {
      const identifier = data.identifier.toLowerCase();
      const user = await db.user.findFirst({
        where:
          data.subjectType === "CANDIDATE" && /^cand-/i.test(identifier)
            ? { role: "CANDIDATE", candidate: { candidateCode: identifier.toUpperCase() } }
            : { role: data.subjectType === "RECRUITER" ? "HR" : "CANDIDATE", email: identifier },
        select: { id: true, email: true },
      });
      if (!user) {
        return {
          error:
            data.subjectType === "RECRUITER"
              ? "No OfferTrust recruiter uses this email. Report it as an email address instead."
              : "No OfferTrust candidate matches this email or OfferTrust ID.",
        };
      }
      subject = { subjectRef: user.id, subjectLabel: user.email };
      break;
    }
    case "DOCUMENT":
      if (!offer?.documentSha256)
        return { error: "Enter the OfferTrust ID of the letter you are reporting." };
      subject = { subjectRef: offer.documentSha256, subjectLabel: offer.documentSha256 };
      break;
    default: {
      const normalized = normalizeIdentifier(
        data.subjectType as (typeof externalSubjects)[number],
        data.identifier,
      );
      if (!normalized) return { error: "Check the identifier format." };
      subject = { subjectRef: normalized, subjectLabel: normalized };
    }
  }
  if (reporter && isSubject(reporter, { subjectType: data.subjectType, ...subject })) {
    return { error: "You cannot file a report about yourself or your own company." };
  }

  try {
    const result = await db.$transaction(
      (transaction) =>
        fileReport(transaction, {
          subjectType: data.subjectType,
          ...subject,
          category: data.category,
          description: data.description,
          reporterId: reporter?.id ?? null,
          reporterEmail: reporter ? null : data.reporterEmail,
          offerId: offer?.id ?? null,
          evidenceSha256: offer?.documentSha256 ?? null,
        }),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return { filed: { grouped: result.grouped, signedIn: Boolean(reporter) } };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return { error: "The report could not be saved. Try again." };
    }
    throw error;
  }
}
