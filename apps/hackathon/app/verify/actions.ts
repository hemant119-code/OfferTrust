"use server";

import { headers } from "next/headers";
import { analyzeLetter, InvalidLetter } from "@/lib/letter-analysis";
import type { Signal } from "@/lib/fraud-rules";
import { allowRequest } from "@/lib/rate-limit";

export type PublicUpload = {
  error?: string;
  record?: { code: string; status: string };
  risk?: { signals: Signal[]; score: number; highRisk: boolean };
};

/** Public PDF check, rate limited to 12 per minute per IP. Returns the matching offer record and risk signals without saving the file. */
export async function checkPdf(_previous: PublicUpload, form: FormData): Promise<PublicUpload> {
  const source = (await headers()).get("x-vercel-forwarded-for") ?? "local";
  if (!allowRequest(`public-pdf:${source}`, 12, 60_000))
    return { error: "Too many document checks. Try again in a minute." };
  if (!process.env.DATABASE_URL)
    return { error: "Offer lookup will be available when the database is connected." };
  try {
    const { record, signals, score, highRisk } = await analyzeLetter(form.get("letter"));
    return { record, risk: { signals, score, highRisk } };
  } catch (error) {
    if (error instanceof InvalidLetter) return { error: error.message };
    throw error;
  }
}
