/**
 * Loader, adapted from Kokonut UI (MIT, see LICENSE.md): four masked conic rings spinning at different
 * speeds. The rings use `currentColor`, which `.loader-rings` sets to the brand blue.
 */
import type { CSSProperties, HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

interface LoaderProps extends Omit<HTMLAttributes<HTMLDivElement>, "title" | "children"> {
  title?: string;
  /** Pass an empty string to show the title alone. */
  subtitle?: string;
  size?: "sm" | "md" | "lg";
}

const SIZE_CONFIG = {
  sm: { container: "size-20", title: "text-sm font-medium", subtitle: "text-xs", maxWidth: "max-w-48" },
  md: { container: "size-32", title: "text-base font-medium", subtitle: "text-sm", maxWidth: "max-w-56" },
  lg: { container: "size-40", title: "text-lg font-semibold", subtitle: "text-base", maxWidth: "max-w-64" },
} as const;

/** A thin ring: transparent inside `from`, opaque between the middle stops, transparent again past `to`. */
function ring(from: number, to: number): Pick<CSSProperties, "mask" | "WebkitMask"> {
  const mask = `radial-gradient(circle at 50% 50%, transparent ${from}%, black ${from + 2}%, black ${to - 2}%, transparent ${to}%)`;
  return { mask, WebkitMask: mask };
}

const RINGS: { id: string; style: CSSProperties }[] = [
  {
    id: "outer",
    style: {
      background: "conic-gradient(from 0deg, transparent 0deg, currentColor 90deg, transparent 180deg)",
      ...ring(35, 41),
      opacity: 0.8,
      animationDuration: "3s",
    },
  },
  {
    id: "primary",
    style: {
      background:
        "conic-gradient(from 0deg, transparent 0deg, currentColor 120deg, color-mix(in srgb, currentColor 50%, transparent) 240deg, transparent 360deg)",
      ...ring(42, 50),
      opacity: 0.9,
      animationDuration: "1.2s",
    },
  },
  {
    id: "counter",
    style: {
      background:
        "conic-gradient(from 180deg, transparent 0deg, color-mix(in srgb, var(--accent) 70%, transparent) 45deg, transparent 90deg)",
      ...ring(52, 58),
      opacity: 0.6,
      animationDuration: "4s",
      animationDirection: "reverse",
    },
  },
  {
    id: "accent",
    style: {
      background:
        "conic-gradient(from 270deg, transparent 0deg, color-mix(in srgb, currentColor 40%, transparent) 20deg, transparent 40deg)",
      ...ring(61, 64),
      opacity: 0.5,
      animationDuration: "3.5s",
    },
  },
];

export default function Loader({
  title = "Loading…",
  subtitle = "",
  size = "md",
  className,
  ...props
}: LoaderProps) {
  const config = SIZE_CONFIG[size];
  return (
    <div className={cn("flex flex-col items-center justify-center gap-6 p-6", className)} {...props}>
      <div aria-hidden="true" className={cn("loader-rings relative", config.container)}>
        {RINGS.map((item) => (
          <div
            className="absolute inset-0 rounded-full motion-safe:animate-spin motion-reduce:animate-pulse"
            key={item.id}
            style={item.style}
          />
        ))}
      </div>
      {/* <output> is a live region, so the title is announced when the loader appears. */}
      <output aria-live="polite" className={cn("block space-y-2 text-center", config.maxWidth)}>
        <span className={cn(config.title, "block leading-tight")}>{title}</span>
        {subtitle && <span className={cn(config.subtitle, "muted block")}>{subtitle}</span>}
      </output>
    </div>
  );
}
