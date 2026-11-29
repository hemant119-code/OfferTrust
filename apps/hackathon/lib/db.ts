import "server-only";
import { PrismaClient } from "@prisma/client";

const runtime = globalThis as typeof globalThis & { offerTrustDb?: PrismaClient };
export const db = runtime.offerTrustDb ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") runtime.offerTrustDb = db;
