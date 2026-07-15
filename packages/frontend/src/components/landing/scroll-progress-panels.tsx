"use client";

import { useEffect, useState } from "react";

export function ScrollProgressPanels({ sectionIds }: { sectionIds: string[] }) {
  const [pct, setPct] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    function update() {
      const y = window.scrollY + window.innerHeight * 0.4;
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = maxScroll > 0 ? Math.min(window.scrollY / maxScroll, 1) : 0;
      setPct(ratio * 100);

      let idx = 0;
      sectionIds.forEach((id, i) => {
        const el = document.getElementById(id);
        if (el) {
          const top = el.getBoundingClientRect().top + window.scrollY;
          if (y >= top) idx = i;
        }
      });
      setActiveIndex(idx);
    }

    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [sectionIds]);

  const trackPct = pct.toFixed(0);

  return (
    <>
      <nav className="luminary-side-panel left" aria-label="Scroll progress">
        <span className="luminary-side-label">Scroll</span>
        <div className="luminary-side-track">
          <div className="luminary-side-track-fill" style={{ height: `${trackPct}%` }} />
        </div>
        {sectionIds.map((id, i) => (
          <div key={id} className={`luminary-side-dot${i === activeIndex ? " active" : ""}`} />
        ))}
        <span className="luminary-side-readout">{trackPct.padStart(2, "0")}</span>
      </nav>
      <nav className="luminary-side-panel right" aria-label="Status">
        <span className="luminary-side-label">Status</span>
        <div className="luminary-side-track">
          <div className="luminary-side-track-fill" style={{ height: `${trackPct}%` }} />
        </div>
        {sectionIds.map((id, i) => (
          <div key={id} className={`luminary-side-dot${i === activeIndex ? " active" : ""}`} />
        ))}
        <span className="luminary-side-readout">DFI</span>
      </nav>
    </>
  );
}
