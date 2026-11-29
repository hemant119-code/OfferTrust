import "server-only";
import type { Prisma } from "@prisma/client";

/** How long an analyzed but unsubmitted upload is kept before it can be submitted no more. */
export const draftLifetimeMs = 30 * 60_000;

/**
 * Deletes every upload draft whose preview window has ended, with its encrypted PDF. Only rows already
 * past `expiresAt` are touched, so a draft created or refreshed concurrently is never removed.
 * Runs on each new preview and from the daily cron, so abandoned drafts do not outlive their window by long.
 * Returns the number of drafts removed.
 */
export async function purgeExpiredDrafts(
  client: Pick<Prisma.TransactionClient, "uploadDraft">,
  now = new Date(),
) {
  const { count } = await client.uploadDraft.deleteMany({ where: { expiresAt: { lte: now } } });
  return count;
}
