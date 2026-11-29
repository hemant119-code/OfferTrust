/** Privacy rules for public compensation insights and transparency figures. Pure so they can be unit tested. */
import { minute } from "./time";

/** A bucket is published only with at least this many distinct contributors (k-anonymity). */
export const minContributors = 5;
/** Rescission rates are shown only for companies with at least this many sealed offers. */
export const minSealedForRate = 10;
/** Published compensation figures move by at most this fraction before rounding. */
export const noiseFraction = 0.015;
const roundTo = 10_000;

export type Contribution = {
  candidateId: string;
  company: string;
  role: string;
  location: string;
  ctc: number;
  createdAt: Date;
};
export type Dimension = "company" | "role" | "location";
export type Bucket = {
  label: string;
  contributors: number;
  p25: number;
  median: number;
  p75: number;
  from: Date;
  to: Date;
};
export const pooledEmployers = "Other verified employers";

/** Linear-interpolated quantile of an ascending list. */
export function quantile(sorted: number[], q: number) {
  if (!sorted.length) return NaN;
  const position = (sorted.length - 1) * q;
  const low = Math.floor(position);
  const high = Math.ceil(position);
  return sorted[low] + (sorted[high] - sorted[low]) * (position - low);
}

export function median(values: number[]) {
  return quantile(
    [...values].sort((a, b) => a - b),
    0.5,
  );
}

/** Deterministic value in [-1, 1] for a key, so reloading a page cannot average the noise away. */
export function keyedUnit(key: string) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index++) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return ((hash >>> 0) / 0xffffffff) * 2 - 1;
}

/** Applies keyed noise of up to 1.5% and rounds to the nearest ₹10,000, so no exact salary is published. */
export function publishAmount(value: number, key: string) {
  return Math.round((value * (1 + keyedUnit(key) * noiseFraction)) / roundTo) * roundTo;
}

/**
 * Published p25, median and p75 for one bucket, or null below `minContributors` (five) distinct people.
 * The noise is keyed to the bucket and its contributor count, so an unchanged bucket always shows the
 * same figures. Re-sorting after noise keeps p25 <= median <= p75.
 */
function summarize(label: string, rows: Contribution[], key: string): Bucket | null {
  // One value per person: their most recent offer in this bucket.
  const latest = new Map<string, Contribution>();
  for (const row of rows) {
    const current = latest.get(row.candidateId);
    if (!current || row.createdAt > current.createdAt) latest.set(row.candidateId, row);
  }
  if (latest.size < minContributors) return null;
  const people = [...latest.values()];
  const sorted = people.map(({ ctc }) => ctc).sort((a, b) => a - b);
  const [p25, mid, p75] = [0.25, 0.5, 0.75]
    .map((q) => publishAmount(quantile(sorted, q), `${key}:${latest.size}:${q}`))
    .sort((a, b) => a - b);
  const dates = people.map(({ createdAt }) => createdAt.getTime());
  return {
    label,
    contributors: latest.size,
    p25,
    median: mid,
    p75,
    from: new Date(Math.min(...dates)),
    to: new Date(Math.max(...dates)),
  };
}

/**
 * Groups contributions and keeps only buckets with enough distinct people. Employers below the
 * threshold are pooled under one unnamed label rather than shown, so a small company is never named.
 */
export function compensationBuckets(rows: Contribution[], dimension: Dimension) {
  const groups = new Map<string, Contribution[]>();
  for (const row of rows) groups.set(row[dimension], [...(groups.get(row[dimension]) ?? []), row]);
  const buckets: Bucket[] = [];
  const pooled: Contribution[] = [];
  for (const [label, group] of groups) {
    const bucket = summarize(label, group, `${dimension}:${label}`);
    if (bucket) buckets.push(bucket);
    else if (dimension === "company") pooled.push(...group);
  }
  buckets.sort((a, b) => b.median - a.median || a.label.localeCompare(b.label));
  const other = pooled.length ? summarize(pooledEmployers, pooled, `company:${pooledEmployers}`) : null;
  return {
    buckets: other ? [...buckets, other] : buckets,
    /** Groups not shown under their own label. */
    suppressed: groups.size - buckets.length,
  };
}

/**
 * The median that the public insights page publishes for one label (for example a role), or undefined when
 * that bucket is suppressed. Public letter checks compare against this figure, never against raw salaries,
 * so a single person's pay (or anyone who has not opted in) cannot change a public result.
 * Labels compare case-insensitively after trimming.
 */
export function publishedMedian(rows: Contribution[], dimension: Dimension, label: string) {
  const wanted = label.trim().toLowerCase();
  if (!wanted) return undefined;
  const matching = rows.filter((row) => row[dimension].trim().toLowerCase() === wanted);
  if (!matching.length) return undefined;
  // Variant spellings ("Data analyst", "data Analyst ") are merged under the first one.
  const canonical = matching[0][dimension].trim();
  const { buckets } = compensationBuckets(
    matching.map((row) => ({ ...row, [dimension]: canonical })),
    dimension,
  );
  return buckets.find((bucket) => bucket.label === canonical)?.median;
}

export function formatLakh(value: number) {
  return `₹${(value / 100_000).toFixed(1)}L`;
}

export function formatDuration(ms: number) {
  if (!Number.isFinite(ms)) return "–";
  const hours = ms / 3_600_000;
  if (hours < 1) return `${Math.max(1, Math.round(ms / minute))} min`;
  if (hours < 48) return `${hours.toFixed(1)} h`;
  return `${(hours / 24).toFixed(1)} days`;
}

/** Share as a whole-number percentage, or null below the publication threshold. */
export function rescissionRate(sealed: number, rescinded: number) {
  return sealed >= minSealedForRate ? Math.round((rescinded / sealed) * 100) : null;
}
