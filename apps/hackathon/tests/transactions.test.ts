import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: {} }));
const { maxTransactionAttempts, serializableTransaction } = await import("../lib/transactions");

const conflict = () =>
  new Prisma.PrismaClientKnownRequestError("write conflict", { code: "P2034", clientVersion: "test" });

describe("serializable transaction retries", () => {
  it("retries a lost race and returns the successful attempt's result", async () => {
    let calls = 0;
    const run = vi.fn(async <T>(work: (client: never) => Promise<T>) => {
      calls++;
      if (calls < 3) throw conflict();
      return work({} as never);
    });
    // The mock stands in for Prisma's generic $transaction, which vi.fn cannot type precisely.
    await expect(serializableTransaction(async () => "done", { run: run as never })).resolves.toBe("done");
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("gives up after the bounded number of attempts and rethrows the conflict", async () => {
    const run = vi.fn(async () => {
      throw conflict();
    });
    await expect(serializableTransaction(async () => "never", { run })).rejects.toMatchObject({
      code: "P2034",
    });
    expect(run).toHaveBeenCalledTimes(maxTransactionAttempts);
  });

  it("does not retry other errors", async () => {
    const run = vi.fn(async () => {
      throw new Error("boom");
    });
    await expect(serializableTransaction(async () => "never", { run })).rejects.toThrow("boom");
    expect(run).toHaveBeenCalledTimes(1);
  });
});
