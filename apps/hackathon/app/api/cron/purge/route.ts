import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { purgeExpiredDrafts } from "@/lib/drafts";
import { purgeExpiredWindows } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Constant-time comparison of the Authorization header with `Bearer CRON_SECRET`. */
function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Daily cleanup called by Vercel Cron (see vercel.json), which sends `Authorization: Bearer $CRON_SECRET`.
 * Removes expired upload drafts with their encrypted PDFs, and finished rate-limit windows.
 */
export async function GET(request: Request) {
  if (!authorized(request)) return new Response("Unauthorized", { status: 401 });
  const [drafts, windows] = await Promise.all([purgeExpiredDrafts(db), purgeExpiredWindows()]);
  return Response.json({ drafts, windows });
}
