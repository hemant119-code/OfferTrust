"use client";
import { useLayoutEffect, useRef, useState } from "react";

/** Counts from zero to the server-rendered value. The real value is rendered first, so it works without JavaScript. */
export function CountUp({ value, duration = 1100 }: { value: number; duration?: number }) {
  const [shown, setShown] = useState(value);
  const started = useRef(false);
  useLayoutEffect(() => {
    if (started.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    started.current = true;
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      setShown(Math.round(value * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    setShown(0);
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);
  return <span aria-hidden>{shown.toLocaleString("en-IN")}</span>;
}

export function Stat({ value, label, note }: { value: number | string; label: string; note?: string }) {
  return (
    <div className="card stat">
      <span className="stat-value">
        {typeof value === "number" ? (
          <>
            <CountUp value={value} />
            <span className="sr-only">{value}</span>
          </>
        ) : (
          value
        )}
      </span>
      <span className="stat-label">{label}</span>
      {note && <small className="muted">{note}</small>}
    </div>
  );
}
