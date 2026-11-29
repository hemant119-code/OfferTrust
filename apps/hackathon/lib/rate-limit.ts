import { createHash } from "node:crypto";

const windows = new Map<string, { count: number; until: number }>();

/**
 * In-memory fixed-window limiter: at most `max` requests per key per window. The map is capped
 * at 10,000 keys; when full, expired windows are evicted and new keys are refused if still full.
 * Each server instance has its own map, so on its own this is not a deployment-wide limit; expensive
 * routes use allowSharedRequest, which adds a database-backed window shared by every instance.
 */
export function allowRequest(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const current = windows.get(key);
  if (current && current.until > now) {
    if (current.count >= max) return false;
    current.count++;
    return true;
  }
  if (windows.size >= 10_000) {
    for (const [entry, window] of windows) {
      if (window.until <= now) windows.delete(entry);
    }
    if (windows.size >= 10_000) return false;
  }
  windows.set(key, { count: 1, until: now + windowMs });
  return true;
}

/** Keys hold IP addresses and emails, so only their hash is stored. */
function storedKey(key: string) {
  return createHash("sha256").update(key).digest("hex");
}

/**
 * Deployment-wide fixed window: one atomic upsert per request counts the hit and starts a fresh window
 * once the old one has ended, so concurrent requests on different instances share a single budget.
 * The local window is checked first, so one instance that is already over its limit makes no query.
 * If the database is unavailable the local decision stands, rather than failing every sign-in.
 */
export async function allowSharedRequest(key: string, max: number, windowMs: number, now = new Date()) {
  if (!allowRequest(key, max, windowMs)) return false;
  if (!process.env.DATABASE_URL) return true;
  try {
    const { db } = await import("@/lib/db");
    const resetAt = new Date(now.getTime() + windowMs);
    const [row] = await db.$queryRaw<{ count: number }[]>`
      INSERT INTO "RateLimitWindow" ("key", "count", "resetAt")
      VALUES (${storedKey(key)}, 1, ${resetAt})
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN "RateLimitWindow"."resetAt" <= ${now} THEN 1
                       ELSE "RateLimitWindow"."count" + 1 END,
        "resetAt" = CASE WHEN "RateLimitWindow"."resetAt" <= ${now} THEN EXCLUDED."resetAt"
                         ELSE "RateLimitWindow"."resetAt" END
      RETURNING "count"`;
    return (row?.count ?? 1) <= max;
  } catch {
    return true;
  }
}

/** Deletes windows that have ended. Called by the daily cleanup cron. */
export async function purgeExpiredWindows(now = new Date()) {
  const { db } = await import("@/lib/db");
  const { count } = await db.rateLimitWindow.deleteMany({ where: { resetAt: { lte: now } } });
  return count;
}
