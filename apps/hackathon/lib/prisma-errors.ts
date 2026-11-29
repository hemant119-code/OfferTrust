import { Prisma } from "@prisma/client";

/** A unique constraint rejected the write, usually because a parallel request created the same row first. */
export const UNIQUE_VIOLATION = "P2002";
/** The row to update or delete no longer exists. */
export const RECORD_NOT_FOUND = "P2025";
/** A serializable transaction lost a race with a concurrent one and was rolled back. */
export const WRITE_CONFLICT = "P2034";

type PrismaErrorCode = typeof UNIQUE_VIOLATION | typeof RECORD_NOT_FOUND | typeof WRITE_CONFLICT;

/** True when `error` is a known Prisma request error with one of the given codes. */
export function isPrismaError(error: unknown, ...codes: PrismaErrorCode[]): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && (codes as string[]).includes(error.code);
}
