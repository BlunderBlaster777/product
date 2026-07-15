"use client";

import { useState } from "react";

export interface FaqEntry {
  question: string;
  answer: string;
}

export function FaqAccordion({ items }: { items: FaqEntry[] }) {
  const [openIndexes, setOpenIndexes] = useState<Set<number>>(new Set());

  const allOpen = openIndexes.size === items.length;

  function toggle(i: number) {
    setOpenIndexes((current) => {
      const next = new Set(current);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  }

  function toggleAll() {
    if (allOpen) {
      // Staggered collapse, reverse order — same cadence as the template.
      [...items].forEach((_, idx) => {
        const i = items.length - 1 - idx;
        setTimeout(() => setOpenIndexes((current) => { const next = new Set(current); next.delete(i); return next; }), idx * 60);
      });
    } else {
      items.forEach((_, i) => {
        setTimeout(() => setOpenIndexes((current) => new Set(current).add(i)), i * 220);
      });
    }
  }

  return (
    <div className="luminary-faq-list">
      <div className="luminary-faq-controls">
        <button type="button" className="luminary-faq-toggle-all" onClick={toggleAll}>
          {allOpen ? "Collapse All" : "Expand All"}
        </button>
      </div>
      {items.map((item, i) => {
        const open = openIndexes.has(i);
        return (
          <div key={item.question} className={`luminary-faq-item${open ? " open" : ""}`}>
            <button type="button" className="luminary-faq-question" onClick={() => toggle(i)}>
              {item.question}
              <span className="luminary-faq-icon" />
            </button>
            <div className="luminary-faq-answer">
              <div className="luminary-faq-answer-inner">{item.answer}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
