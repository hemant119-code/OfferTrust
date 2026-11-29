import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isPrismaError, WRITE_CONFLICT } from "@/lib/prisma-errors";

type Work<T> = (transaction: Prisma.TransactionClient) => Promise<T>;

/**
 * Runs `work` in a serializable transaction. Every state change in the app goes through this, so two
 * requests can never both pass a check (for example "status is still OPEN") and then both write.
 */
export function serializableTransaction<T>(work: Work<T>): Promise<T> {
  return db.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

/** Like `serializableTransaction`, but a lost race returns null so the caller can show a "try again" state. */
export async function trySerializable<T>(work: Work<T>): Promise<T | null> {
  try {
    return await serializableTransaction(work);
  } catch (error) {
    if (isPrismaError(error, WRITE_CONFLICT)) return null;
    throw error;
  }
}
