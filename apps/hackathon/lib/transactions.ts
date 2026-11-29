import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isPrismaError, WRITE_CONFLICT } from "@/lib/prisma-errors";

type Work<T> = (transaction: Prisma.TransactionClient) => Promise<T>;
/** Starts one transaction. Injectable so tests can simulate conflicts without a database. */
type Runner = <T>(
  work: Work<T>,
  settings: { isolationLevel: Prisma.TransactionIsolationLevel },
) => Promise<T>;

/** Attempts per call, including the first. Conflicts on the shared audit-ledger head are short-lived. */
export const maxTransactionAttempts = 3;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs `work` in a serializable transaction. Every state change in the app goes through this, so two
 * requests can never both pass a check (for example "status is still OPEN") and then both write.
 *
 * Most writes also append to the audit ledger, whose single head row makes unrelated writes conflict.
 * A lost race (P2034) is therefore retried up to `maxTransactionAttempts` times with a short jittered
 * backoff. This is safe because a rolled-back attempt leaves no trace: `work` must only touch the
 * database through `transaction` (no emails, HTTP calls or other side effects), and every caller does.
 * The last conflict is rethrown so the caller can show its usual "try again" state.
 */
export async function serializableTransaction<T>(
  work: Work<T>,
  options: { attempts?: number; run?: Runner } = {},
): Promise<T> {
  const attempts = options.attempts ?? maxTransactionAttempts;
  const run: Runner = options.run ?? ((inner, settings) => db.$transaction(inner, settings));
  for (let attempt = 1; ; attempt++) {
    try {
      return await run(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (attempt >= attempts || !isPrismaError(error, WRITE_CONFLICT)) throw error;
      // 10-40 ms, then 20-80 ms: enough for the competing transaction to commit.
      await pause(10 * attempt * (1 + Math.random() * 3));
    }
  }
}

/** Like `serializableTransaction`, but a race still lost after the retries returns null so the caller can show a "try again" state. */
export async function trySerializable<T>(work: Work<T>): Promise<T | null> {
  try {
    return await serializableTransaction(work);
  } catch (error) {
    if (isPrismaError(error, WRITE_CONFLICT)) return null;
    throw error;
  }
}
