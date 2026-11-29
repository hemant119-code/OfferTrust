import { formatLakh, type Bucket } from "@/lib/insights";

/** Single-series horizontal bars. Values are printed beside each bar, so color never carries meaning alone. */
export function BarList({
  rows,
  label,
}: {
  rows: { label: string; value: number; display?: string }[];
  label: string;
}) {
  const max = Math.max(1, ...rows.map(({ value }) => value));
  if (!rows.length) return <p className="muted">Nothing to show yet.</p>;
  return (
    <ul className="bars" aria-label={label}>
      {rows.map((row, index) => (
        <li key={row.label} className="bar-row" title={`${row.label}: ${row.display ?? row.value}`}>
          <span>{row.label}</span>
          <span className="bar-track" aria-hidden>
            <span
              className="bar-fill block"
              style={{ width: `${(row.value / max) * 100}%`, animationDelay: `${index * 80}ms` }}
            />
          </span>
          <span className="bar-value">{row.display ?? row.value.toLocaleString("en-IN")}</span>
        </li>
      ))}
    </ul>
  );
}

/** P25 to P75 band with a median tick, all buckets on one shared scale. */
export function RangeChart({ buckets, label }: { buckets: Bucket[]; label: string }) {
  if (!buckets.length) return <p className="muted">No group has enough contributors to publish yet.</p>;
  const low = Math.min(...buckets.map(({ p25 }) => p25)) * 0.9;
  const high = Math.max(...buckets.map(({ p75 }) => p75)) * 1.05;
  const x = (value: number) => ((value - low) / (high - low)) * 100;
  return (
    <div className="stack">
      <ul className="bars" aria-label={label}>
        {buckets.map((bucket, index) => {
          const tip = `${bucket.label}: median ${formatLakh(bucket.median)}, middle half ${formatLakh(bucket.p25)}–${formatLakh(bucket.p75)}, ${bucket.contributors} people`;
          return (
            <li key={bucket.label} className="range-row" title={tip}>
              <span>
                {bucket.label} <small className="muted">· {bucket.contributors}</small>
              </span>
              <span className="range-track" aria-hidden>
                <span
                  className="range-band"
                  style={{
                    left: `${x(bucket.p25)}%`,
                    width: `${Math.max(1, x(bucket.p75) - x(bucket.p25))}%`,
                    animationDelay: `${index * 90}ms`,
                  }}
                />
                <span className="range-median" style={{ left: `${x(bucket.median)}%` }} />
              </span>
              <span className="bar-value">
                {formatLakh(bucket.median)}{" "}
                <small className="muted">
                  ({formatLakh(bucket.p25)}–{formatLakh(bucket.p75)})
                </small>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="muted text-sm">
        Dark tick is the median annual CTC. The band spans the 25th to 75th percentile. Scale{" "}
        {formatLakh(low)} to {formatLakh(high)}.
      </p>
    </div>
  );
}
