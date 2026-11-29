import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { isPrismaError, RECORD_NOT_FOUND, UNIQUE_VIOLATION, WRITE_CONFLICT } from "../lib/prisma-errors";

const prismaError = (code: string) =>
  new Prisma.PrismaClientKnownRequestError("test", { code, clientVersion: "test" });

describe("Prisma error matching", () => {
  it("matches only the listed codes of a known request error", () => {
    expect(isPrismaError(prismaError("P2034"), WRITE_CONFLICT)).toBe(true);
    expect(isPrismaError(prismaError("P2002"), WRITE_CONFLICT, UNIQUE_VIOLATION)).toBe(true);
    expect(isPrismaError(prismaError("P2025"), WRITE_CONFLICT)).toBe(false);
    expect(isPrismaError(new Error("P2034"), WRITE_CONFLICT, RECORD_NOT_FOUND)).toBe(false);
  });
});
