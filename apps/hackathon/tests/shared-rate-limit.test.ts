import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Stands in for Prisma: the shared window's atomic upsert and the cron's cleanup.
const queryRaw = vi.fn();
const deleteMany = vi.fn();
vi.mock("@/lib/db", () => ({ db: { $queryRaw: queryRaw, rateLimitWindow: { deleteMany } } }));
const { allowRequest, allowSharedRequest, purgeExpiredWindows } = await import("../lib/rate-limit");

describe("shared rate limiter", () => {
  const original = process.env.DATABASE_URL;
  beforeEach(() => {
    process.env.DATABASE_URL = "postgresql://test";
    queryRaw.mockReset();
    deleteMany.mockReset();
  });
  afterEach(() => {
    process.env.DATABASE_URL = original;
  });

  it("allows a request while the shared count is within the limit", async () => {
    queryRaw.mockResolvedValue([{ count: 2 }]);
    await expect(allowSharedRequest("shared:within", 2, 60_000)).resolves.toBe(true);
  });

  it("refuses once another instance has used up the shared budget", async () => {
    queryRaw.mockResolvedValue([{ count: 3 }]);
    await expect(allowSharedRequest("shared:over", 2, 60_000)).resolves.toBe(false);
  });

  it("stores only a SHA-256 hash of the key, never the IP or email", async () => {
    queryRaw.mockResolvedValue([{ count: 1 }]);
    await allowSharedRequest("login:person@example.com", 5, 60_000);
    const values = queryRaw.mock.calls[0].slice(1).map(String);
    expect(values.some((value) => value.includes("person@example.com"))).toBe(false);
    expect(values.some((value) => /^[0-9a-f]{64}$/.test(value))).toBe(true);
  });

  it("keeps the local decision when the database is unavailable", async () => {
    queryRaw.mockRejectedValue(new Error("connection refused"));
    await expect(allowSharedRequest("shared:down", 2, 60_000)).resolves.toBe(true);
  });

  it("makes no query when the local window already refuses the key", async () => {
    await allowSharedRequest("shared:local", 1, 60_000);
    queryRaw.mockClear();
    await expect(allowSharedRequest("shared:local", 1, 60_000)).resolves.toBe(false);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("uses only the local window without a database", async () => {
    delete process.env.DATABASE_URL;
    await expect(allowSharedRequest("shared:nodb", 1, 60_000)).resolves.toBe(true);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("deletes ended windows for the cleanup cron", async () => {
    deleteMany.mockResolvedValue({ count: 4 });
    const now = new Date("2026-11-29T00:00:00Z");
    await expect(purgeExpiredWindows(now)).resolves.toBe(4);
    expect(deleteMany).toHaveBeenCalledWith({ where: { resetAt: { lte: now } } });
  });
});

describe("local limiter memory cap", () => {
  afterEach(() => vi.useRealTimers());

  it("evicts ended windows when 10,000 keys are stored, then admits new keys", () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    for (let index = 0; index < 10_000; index++) allowRequest(`cap:${index}`, 1, 1_000);
    vi.setSystemTime(2_000);
    expect(allowRequest("cap:new", 1, 1_000)).toBe(true);
  });

  it("refuses new keys while all 10,000 windows are still open", () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    for (let index = 0; index < 10_000; index++) allowRequest(`full:${index}`, 1, 60_000);
    expect(allowRequest("full:new", 1, 60_000)).toBe(false);
  });
});
