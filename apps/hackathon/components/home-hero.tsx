"use client";

import { useState, type ReactNode } from "react";
import TopoBackground from "@/components/kokonut/topo-background";
import { SealScene } from "@/components/seal-animation";

/**
 * Home page hero over a live contour map. Both the map and the seal scene loop for longer than five
 * seconds, so one keyboard-reachable button pauses them together (WCAG 2.2.2).
 */
export function HomeHero({ intro, preview }: { intro: ReactNode; preview: ReactNode }) {
  const [paused, setPaused] = useState(false);
  return (
    <TopoBackground paused={paused} speed={0.6} className="hero-band">
      <section className="shell hero">
        <div data-topo-avoid>{intro}</div>
        <aside className="preview" data-topo-avoid>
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
          {preview}
        </aside>
      </section>
    </TopoBackground>
  );
}
