"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/access";
import { decryptBytes, encryptBytes, makeOfferCode } from "@/lib/crypto";
import { db } from "@/lib/db";
import { isPrismaError, UNIQUE_VIOLATION, WRITE_CONFLICT } from "@/lib/prisma-errors";
import { serializableTransaction } from "@/lib/transactions";
import { fraudSignals, summarizeRisk, type Signal } from "@/lib/fraud-rules";
import { analyzeLetter, InvalidLetter } from "@/lib/letter-analysis";
import { allowSharedRequest } from "@/lib/rate-limit";
import { appendAudit } from "@/lib/audit-ledger";
import { draftLifetimeMs, purgeExpiredDrafts } from "@/lib/drafts";
import { minute } from "@/lib/time";

export type LetterPreview = {
  error?: string;
  existingCode?: string;
  token?: string;
  companyId?: string;
  aiPrefill?: boolean;
  fields?: {
    role: string;
    location: string;
    ctc: number | null;
    fixed: number | null;
    variable: number | null;
    joiningDate: string;
    expiresAt: string;
  };
  risk?: { signals: Signal[]; score: number; highRisk: boolean };
};

/**
 * Candidate only, rate limited to 12 per minute. Analyzes an uploaded PDF and stores it encrypted as the
 * candidate's single upload draft for 30 minutes; a new preview replaces any earlier draft.
 */
export async function previewLetter(_previous: LetterPreview, form: FormData): Promise<LetterPreview> {
  const user = await requireUser("CANDIDATE");
  if (!(await allowSharedRequest(`candidate-pdf:${user.id}`, 12, minute)))
    return { error: "Try again in a minute." };
  try {
    const letter = await analyzeLetter(form.get("letter"), user);
    if (letter.sameOwnerDocument || letter.signedForOwner) {
      return { error: "You already have this document in My offers.", existingCode: letter.record?.code };
    }
    const token = randomUUID();
    const data = {
      token,
      documentBytes: encryptBytes(letter.bytes, `draft:${token}`),
      documentSha256: letter.digest,
      documentSketch: letter.sketch,
      recognizedCompanyId: letter.company?.id,
      fraudSignals: letter.signals,
      expiresAt: new Date(Date.now() + draftLifetimeMs),
    };
    // Abandoned previews (from anyone) are removed here as well as by the daily cron.
    await purgeExpiredDrafts(db);
    await db.uploadDraft.upsert({
      where: { ownerId: user.id },
      update: { ...data, recognizedCompanyId: data.recognizedCompanyId ?? null },
      create: { ownerId: user.id, ...data },
    });
    const { role, location, ctc, fixed, variable, joiningDate, expiresAt } = letter.fields;
    return {
      token,
      companyId: letter.company?.id ?? letter.suggestedCompanyId,
      aiPrefill: letter.aiPrefill,
      fields: { role, location, ctc, fixed, variable, joiningDate, expiresAt },
      risk: { score: letter.score, signals: letter.signals, highRisk: letter.highRisk },
    };
  } catch (error) {
    if (error instanceof InvalidLetter) return { error: error.message };
    throw error;
  }
}

const amount = z
  .string()
  .regex(/^\d{1,9}$/)
  .transform(Number)
  .pipe(z.number().int().max(500_000_000));
const submission = z.object({
  token: z.uuid(),
  companyId: z.cuid(),
  role: z.string().trim().min(2).max(100),
  location: z.string().trim().min(2).max(85),
  ctc: amount,
  fixed: amount,
  variable: amount,
  joiningDate: z.iso.date(),
  expiresAt: z.iso.date(),
});

/**
 * Candidate only. Turns the matching unexpired draft into a pending offer in a serializable transaction.
 * Rejects duplicates, adds a mismatch signal if the chosen company differs from the letter, and opens a review or fraud case.
 */
export async function submitLetter(
  _previous: { error?: string },
  form: FormData,
): Promise<{ error?: string }> {
  const user = await requireUser("CANDIDATE");
  const parsed = submission.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Choose a company and check the offer details before submitting." };
  const { token, companyId, joiningDate, expiresAt, ...fields } = parsed.data;
  const offerCode = makeOfferCode();
  const now = new Date();
  try {
    const result = await serializableTransaction(async (transaction) => {
      const [draft, company] = await Promise.all([
        transaction.uploadDraft.findFirst({ where: { ownerId: user.id, token, expiresAt: { gt: now } } }),
        transaction.company.findUnique({ where: { id: companyId }, select: { status: true } }),
      ]);
      if (!draft) {
        // An expired draft for this owner is deleted now rather than waiting for the next purge.
        await transaction.uploadDraft.deleteMany({ where: { ownerId: user.id, expiresAt: { lte: now } } });
        return "This preview has expired or was replaced. Analyze the PDF again.";
      }
      if (!company) return "Choose a company from the list.";
      const existing = await transaction.offer.findFirst({
        where: {
          candidateId: user.id,
          OR: [
            { documentSha256: draft.documentSha256 },
            {
              companyId,
              role: { equals: fields.role, mode: "insensitive" },
              offerStatus: { in: ["OFFERED", "ACCEPTED"] },
              verificationStatus: { notIn: ["REJECTED", "EXPIRED"] },
              OR: [{ expiresAt: { gt: now } }, { offerStatus: "ACCEPTED" }],
            },
          ],
        },
        select: { id: true },
      });
      if (existing) return "You already have this file or an active offer for the same company and role.";
      const signals = fraudSignals.parse(draft.fraudSignals);
      if (draft.recognizedCompanyId && draft.recognizedCompanyId !== companyId) {
        signals.push({
          code: "CLAIMED_COMPANY_MISMATCH",
          severity: "HIGH",
          points: 25,
          message: "The selected company differs from the company name extracted from the letter.",
        });
      }
      const risk = summarizeRisk(signals);
      // Deleting the draft claims it, so the same preview cannot be submitted twice.
      const claimed = await transaction.uploadDraft.deleteMany({
        where: { ownerId: user.id, token, expiresAt: { gt: now } },
      });
      if (!claimed.count) return "This preview is no longer available. Analyze the PDF again.";
      const offer = await transaction.offer.create({
        data: {
          ...fields,
          offerCode,
          companyId,
          candidateId: user.id,
          candidateName: user.name,
          candidateEmail: user.email,
          source: "UPLOADED_BY_CANDIDATE",
          joiningDate: new Date(joiningDate),
          expiresAt: new Date(`${expiresAt}T23:59:59.999Z`),
          documentSha256: draft.documentSha256,
          documentSketch: draft.documentSketch,
          // Re-encrypt under the offer code so the ciphertext is bound to the new offer, not the draft.
          documentBytes: encryptBytes(
            decryptBytes(draft.documentBytes, `draft:${token}`),
            `offer:${offerCode}`,
          ),
          fraudScore: risk.score,
          fraudSignals: risk.signals,
          ...(company.status === "VERIFIED" ? { reviewRequest: { create: {} } } : {}),
          ...(risk.highRisk || user.isBlacklisted
            ? {
                fraudCase: {
                  create: {
                    reason: risk.highRisk
                      ? "High-risk document signals"
                      : "Manual review required for this account",
                  },
                },
              }
            : {}),
        },
        select: { id: true },
      });
      await appendAudit(transaction, {
        actorId: user.id,
        entityType: "OFFER",
        entityId: offer.id,
        action: "UPLOAD_SUBMITTED",
        metadata: { code: offerCode, verification: "PENDING_VERIFICATION", risk: String(risk.score) },
      });
      return null;
    });
    if (result) return { error: result };
  } catch (error) {
    if (isPrismaError(error, UNIQUE_VIOLATION, WRITE_CONFLICT)) {
      return { error: "The upload changed while submitting. Try again." };
    }
    throw error;
  }
  redirect("/candidate");
}
