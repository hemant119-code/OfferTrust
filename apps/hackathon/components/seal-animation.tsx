"use client";

import { useState } from "react";

/**
 * Looping illustration: a letter is scanned, its QR resolves and the signed seal stamps it. Pure SVG + CSS.
 * The loop runs longer than five seconds next to page content, so a keyboard-reachable button pauses it
 * (WCAG 2.2.2). Reduced-motion users already get a still image from the CSS.
 */
export function SealAnimation() {
  const [paused, setPaused] = useState(false);
  return (
    <div className="seal-wrap">
      <SealScene paused={paused} />
      <button
        type="button"
        className="button button-outline seal-toggle"
        aria-pressed={paused}
        onClick={() => setPaused((value) => !value)}
      >
        {paused ? "Play animation" : "Pause animation"}
      </button>
    </div>
  );
}

function SealScene({ paused }: { paused: boolean }) {
  const lines = [
    [64, 92, 150],
    [64, 108, 170],
    [64, 124, 120],
    [64, 148, 165],
    [64, 164, 140],
    [64, 180, 95],
  ];
  const qr = [
    [0, 0],
    [12, 0],
    [24, 0],
    [0, 12],
    [24, 12],
    [0, 24],
    [12, 24],
    [36, 24],
    [36, 0],
    [24, 36],
    [0, 36],
    [36, 36],
  ];
  return (
    <svg
      className={paused ? "seal-scene paused" : "seal-scene"}
      viewBox="0 0 320 320"
      role="img"
      aria-label="An offer letter is scanned and stamped as verified"
    >
      <defs>
        <linearGradient id="beam" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#7fe0b0" stopOpacity="0" />
          <stop offset="1" stopColor="#7fe0b0" stopOpacity="0.8" />
        </linearGradient>
        <clipPath id="paper-clip">
          <rect x="44" y="24" width="220" height="250" rx="10" />
        </clipPath>
      </defs>
      <rect className="paper" x="44" y="24" width="220" height="250" rx="10" />
      <rect x="64" y="46" width="34" height="34" rx="7" fill="#174e3e" />
      <path
        d="M73 63l6 6 10-12"
        fill="none"
        stroke="#fff"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="108" y="52" width="92" height="9" rx="4" fill="#192a24" />
      <rect x="108" y="67" width="60" height="7" rx="3.5" fill="#a9b8b0" />
      {lines.map(([x, y, width], index) => (
        <rect
          key={y}
          className="text-line"
          x={x}
          y={y}
          width={width}
          height="7"
          rx="3.5"
          style={{ animationDelay: `${index * 90}ms` }}
        />
      ))}
      <g className="qr" transform="translate(64 206)">
        {qr.map(([x, y], index) => (
          <rect
            key={index}
            x={x}
            y={y}
            width="10"
            height="10"
            rx="2"
            style={{ animationDelay: `${(index % 4) * 120}ms` }}
          />
        ))}
      </g>
      <g clipPath="url(#paper-clip)">
        <rect className="beam" x="44" y="10" width="220" height="26" fill="url(#beam)" />
      </g>
      <g className="seal">
        <circle cx="212" cy="222" r="38" fill="#174e3e" />
        <circle cx="212" cy="222" r="31" fill="none" stroke="#7fe0b0" strokeWidth="2" strokeDasharray="4 4" />
        <path
          className="seal-tick"
          d="M197 222l10 10 19-21"
          fill="none"
          stroke="#fff"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      <g className="chip">
        <rect x="76" y="284" width="168" height="30" rx="15" fill="#e5f0e7" />
        <circle cx="96" cy="299" r="5" fill="#2f8f63" />
        <text x="108" y="304" fontSize="13" fontWeight="700" fill="#174e3e">
          Signature verified
        </text>
      </g>
    </svg>
  );
}
