import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { activeOfferFilter, highestScope } from "../lib/consent";
import { cn } from "../lib/cn";

vi.mock("server-only", () => ({}));
// trySerializable calls the real runner, so the mock database's $transaction plays the lost race.
const transaction = vi.fn();
vi.mock("@/lib/db", () => ({ db: { $transaction: transaction } }));
const { trySerializable } = await import("../lib/transactions");

describe("consent helpers", () => {
  it("picks the most permissive scope and falls back when there is none", () => {
    expect(highestScope(["EXISTENCE_ONLY", "FULL", "SUMMARY"], "HIDDEN")).toBe("FULL");
    expect(highestScope([], "SUMMARY")).toBe("SUMMARY");
    expect(highestScope(["HIDDEN"], "EXISTENCE_ONLY")).toBe("EXISTENCE_ONLY");
  });

  it("counts only verified offers from verified companies that are accepted or still open", () => {
    const now = new Date("2026-11-29T00:00:00Z");
    expect(activeOfferFilter(now)).toEqual({
      verificationStatus: "VERIFIED",
      company: { status: "VERIFIED" },
      OR: [{ offerStatus: "ACCEPTED" }, { offerStatus: "OFFERED", expiresAt: { gt: now } }],
    });
  });
});

describe("trySerializable", () => {
  it("returns null when every attempt loses a write race", async () => {
    transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("write conflict", { code: "P2034", clientVersion: "test" }),
    );
    await expect(trySerializable(async () => "never")).resolves.toBeNull();
  });

  it("rethrows errors that are not write conflicts", async () => {
    transaction.mockRejectedValue(new Error("disk full"));
    await expect(trySerializable(async () => "never")).rejects.toThrow("disk full");
  });

  it("returns the result when the transaction commits", async () => {
    transaction.mockImplementation(async (work: (client: never) => Promise<string>) => work({} as never));
    await expect(trySerializable(async () => "saved")).resolves.toBe("saved");
  });
});

describe("cn", () => {
  it("joins class names and drops empty ones", () => {
    expect(cn("button", false, null, undefined, "", "button-outline")).toBe("button button-outline");
  });
});
