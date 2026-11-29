import { describe, expect, it } from "vitest";
import {
  compensationBuckets,
  formatDuration,
  keyedUnit,
  minContributors,
  noiseFraction,
  pooledEmployers,
  publishAmount,
  quantile,
  rescissionRate,
  type Contribution,
} from "../lib/insights";

const at = new Date("2026-10-01T00:00:00Z");
const row = (
  candidateId: string,
  company: string,
  ctc: number,
  extra: Partial<Contribution> = {},
): Contribution => ({
  candidateId,
  company,
  role: "Engineer",
  location: "Pune",
  ctc,
  createdAt: at,
  ...extra,
});

describe("insight privacy rules", () => {
  it("interpolates quantiles", () => {
    expect(quantile([10, 20, 30, 40], 0.5)).toBe(25);
    expect(quantile([10, 20, 30, 40], 0.25)).toBe(17.5);
  });

  it("hides buckets below the contributor threshold and pools small employers without naming them", () => {
    const rows = [
      ...Array.from({ length: minContributors }, (_, index) =>
        row(`a${index}`, "Acme", 1_500_000 + index * 10_000),
      ),
      ...Array.from({ length: 3 }, (_, index) => row(`b${index}`, "Tiny Co", 900_000)),
      ...Array.from({ length: 2 }, (_, index) => row(`c${index}`, "Small Ltd", 800_000)),
    ];
    const { buckets, suppressed } = compensationBuckets(rows, "company");
    expect(buckets.map(({ label }) => label)).toEqual(["Acme", pooledEmployers]);
    expect(buckets.some(({ label }) => label === "Tiny Co" || label === "Small Ltd")).toBe(false);
    expect(suppressed).toBe(2);
  });

  it("counts people, not offers, toward the threshold", () => {
    const rows = Array.from({ length: 8 }, (_, index) =>
      row(`p${index % 4}`, "Acme", 1_000_000, { createdAt: new Date(at.getTime() + index) }),
    );
    expect(compensationBuckets(rows, "company").buckets).toEqual([]);
  });

  it("publishes rounded, bounded, stable and ordered figures", () => {
    const value = 1_234_567;
    const published = publishAmount(value, "role:Engineer");
    expect(published % 10_000).toBe(0);
    expect(Math.abs(published - value)).toBeLessThanOrEqual(value * noiseFraction + 5_000);
    expect(publishAmount(value, "role:Engineer")).toBe(published);
    for (const key of ["a", "b", "c", "role:x"]) expect(Math.abs(keyedUnit(key))).toBeLessThanOrEqual(1);
    const [bucket] = compensationBuckets(
      Array.from({ length: 6 }, (_, index) => row(`r${index}`, "Acme", 1_000_000 + index * 100_000)),
      "role",
    ).buckets;
    expect(bucket.p25).toBeLessThanOrEqual(bucket.median);
    expect(bucket.median).toBeLessThanOrEqual(bucket.p75);
    expect(bucket.contributors).toBe(6);
  });

  it("withholds rescission rates for small issuers", () => {
    expect(rescissionRate(9, 1)).toBeNull();
    expect(rescissionRate(20, 1)).toBe(5);
  });

  it("formats durations", () => {
    expect(formatDuration(30 * 60_000)).toBe("30 min");
    expect(formatDuration(5 * 3_600_000)).toBe("5.0 h");
    expect(formatDuration(3 * 86_400_000)).toBe("3.0 days");
  });
});
