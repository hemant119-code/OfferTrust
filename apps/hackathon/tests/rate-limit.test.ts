import { afterEach, describe, expect, it, vi } from "vitest";
import { allowRequest } from "../lib/rate-limit";

describe("rate limiter", () => {
  afterEach(() => vi.useRealTimers());

  it("blocks a key after its limit and keeps other keys independent", () => {
    for (let attempt = 0; attempt < 3; attempt++) expect(allowRequest("login:a@test", 3, 60_000)).toBe(true);
    expect(allowRequest("login:a@test", 3, 60_000)).toBe(false);
    expect(allowRequest("login:b@test", 3, 60_000)).toBe(true);
  });

  it("opens again once the window has passed", () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    expect(allowRequest("report:window", 1, 1_000)).toBe(true);
    expect(allowRequest("report:window", 1, 1_000)).toBe(false);
    vi.setSystemTime(1_001);
    expect(allowRequest("report:window", 1, 1_000)).toBe(true);
  });
});
