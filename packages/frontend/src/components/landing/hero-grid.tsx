"use client";

import { useEffect, useRef } from "react";

/**
 * Mouse-reactive grid background for the hero — a radial spotlight mask
 * follows the cursor (lerp-smoothed), only while the pointer is in the
 * lower portion of the hero. Ported from the Luminary template's
 * lerpGrid()/mousemove handler as a self-contained effect on a ref'd div.
 */
export function HeroGrid({ heroRef }: { heroRef: React.RefObject<HTMLElement | null> }) {
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const gridEl = gridRef.current;
    const heroEl = heroRef.current;
    if (!gridEl || !heroEl) return;

    let gx = 0;
    let gy = 0;
    let tx = 0;
    let ty = 0;
    let frame = 0;

    function onMouseMove(e: MouseEvent) {
      const heroRect = heroEl!.getBoundingClientRect();
      const gridRect = gridEl!.getBoundingClientRect();
      const activeTop = heroRect.top + heroRect.height * 0.3;
      if (e.clientY >= activeTop && e.clientY <= heroRect.bottom) {
        tx = e.clientX - gridRect.left;
        ty = e.clientY - gridRect.top;
      } else {
        tx = gridRect.width / 2;
        ty = gridRect.height * 0.3;
      }
    }

    function lerp() {
      gx += (tx - gx) * 0.08;
      gy += (ty - gy) * 0.08;
      gridEl!.style.setProperty("--mx", `${gx}px`);
      gridEl!.style.setProperty("--my", `${gy}px`);
      frame = requestAnimationFrame(lerp);
    }

    document.addEventListener("mousemove", onMouseMove);
    frame = requestAnimationFrame(lerp);
    return () => {
      document.removeEventListener("mousemove", onMouseMove);
      cancelAnimationFrame(frame);
    };
  }, [heroRef]);

  return <div ref={gridRef} className="luminary-hero-grid" />;
}
