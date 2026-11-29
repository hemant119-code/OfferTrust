"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/access";
import { applyCandidateTransition } from "@/lib/candidate-offers";
import { isPrismaError, WRITE_CONFLICT } from "@/lib/prisma-errors";
import { serializableTransaction } from "@/lib/transactions";
import { offerCodePattern } from "@/lib/crypto";

/**
 * Candidate only, for their own offer. Validates the input, then applies the change through
 * applyCandidateTransition in a serializable transaction and redirects with the outcome.
 */
export async function changeCandidateStatus(code: string, next: string) {
  const user = await requireUser("CANDIDATE");
  const parsed = z
    .object({
      code: z.string().regex(offerCodePattern),
      next: z.enum(["ACCEPTED", "DECLINED", "JOINED", "WITHDRAWN"]),
    })
    .safeParse({ code, next });
  if (!parsed.success) redirect("/candidate");
  const path = `/candidate/${code}`;
  try {
    const result = await serializableTransaction((transaction) =>
      applyCandidateTransition(transaction, {
        candidateId: user.id,
        offerCode: parsed.data.code,
        next: parsed.data.next,
      }),
    );
    redirect(`${path}?${result}=1`);
  } catch (error) {
    if (isPrismaError(error, WRITE_CONFLICT)) redirect(`${path}?error=1`);
    throw error;
  }
}
