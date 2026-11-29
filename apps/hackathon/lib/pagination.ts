/** Rows per page in work queues (admin investigations and appeals, recruiter reviews). */
export const queuePageSize = 25;

/**
 * Reads a 1-based page number from a search param. Anything missing, malformed or out of range becomes 1,
 * so a hand-edited URL cannot ask the database for a huge offset.
 */
export function pageNumber(raw: string | string[] | undefined, maxPage = 10_000) {
  const value = Number(Array.isArray(raw) ? raw[0] : raw);
  return Number.isInteger(value) && value >= 1 && value <= maxPage ? value : 1;
}

/** Prisma skip/take for a page. Pair it with an orderBy that ends in a unique column so pages never overlap. */
export function pageWindow(page: number, size = queuePageSize) {
  return { skip: (page - 1) * size, take: size };
}

export function pageCount(total: number, size = queuePageSize) {
  return Math.max(1, Math.ceil(total / size));
}
