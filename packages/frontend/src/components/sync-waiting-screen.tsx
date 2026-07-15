"use client";

import { useEffect, useState } from "react";
import type { WalletSyncState } from "@/lib/types";

const MESSAGES = [
  "Scanning the chain for your trades",
  "Mapping token flows",
  "Building cost basis lots",
  "Calculating your PnL",
];
const MESSAGE_INTERVAL_MS = 2_800;

export function isSyncInProgress(wallets: WalletSyncState[]): boolean {
  return wallets.some((w) => w.last_synced_block === null || w.sync_status === "running");
}

export function SyncWaitingScreen({ onComplete }: { wallets: WalletSyncState[] | null; onComplete: () => void }) {
  const [displayPct, setDisplayPct] = useState(0);
  const [msgIndex, setMsgIndex] = useState(0);
  const [msgVisible, setMsgVisible] = useState(true);

  // Progress bar: animate 0→85% over 12s, then stall until onComplete is called externally.
  // The parent calls onComplete when sync is confirmed done; we then jump to 100%.
  useEffect(() => {
    const id = requestAnimationFrame(() => setDisplayPct(85));
    return () => cancelAnimationFrame(id);
  }, []);

  // Cycling messages
  useEffect(() => {
    const id = setInterval(() => {
      setMsgVisible(false);
      setTimeout(() => {
        setMsgIndex((i) => (i + 1) % MESSAGES.length);
        setMsgVisible(true);
      }, 350);
    }, MESSAGE_INTERVAL_MS);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-4 text-center">

      {/* Orbital animation */}
      <div className="relative mb-12 h-28 w-28">
        {/* Outer ring — slow pulse */}
        <div
          className="absolute inset-0 rounded-full border border-silver/10"
          style={{ animation: "ping 3s cubic-bezier(0,0,0.2,1) infinite" }}
        />
        {/* Mid ring — offset pulse */}
        <div
          className="absolute inset-2 rounded-full border border-silver/15"
          style={{ animation: "ping 3s cubic-bezier(0,0,0.2,1) infinite", animationDelay: "0.8s" }}
        />
        {/* Static base ring */}
        <div className="absolute inset-4 rounded-full border border-panel-border" />

        {/* Orbiting dot */}
        <div
          className="absolute inset-0"
          style={{ animation: "spin 2.4s linear infinite" }}
        >
          <div
            className="absolute left-1/2 top-0 h-2 w-2 -translate-x-1/2 -translate-y-1 rounded-full bg-silver"
            style={{ boxShadow: "0 0 6px 2px rgba(176,184,196,0.4)" }}
          />
        </div>

        {/* Second orbiting dot, counter-phase */}
        <div
          className="absolute inset-0"
          style={{ animation: "spin 2.4s linear infinite", animationDelay: "-1.2s" }}
        >
          <div
            className="absolute left-1/2 top-0 h-1.5 w-1.5 -translate-x-1/2 -translate-y-0.5 rounded-full bg-slate-light/60"
          />
        </div>

        {/* Center cube icon */}
        <div className="absolute inset-0 flex items-center justify-center">
          <svg viewBox="0 0 145 168" fill="none" className="h-9 w-9 opacity-70">
            <g stroke="#aca696" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="65" y1="2" x2="2" y2="42" />
              <line x1="65" y1="2" x2="128" y2="42" />
              <line x1="2" y1="42" x2="2" y2="119" />
              <line x1="128" y1="42" x2="128" y2="119" />
              <line x1="2" y1="119" x2="65" y2="160" />
              <line x1="128" y1="119" x2="65" y2="160" />
              <line x1="65" y1="2" x2="65" y2="160" />
              <line x1="65" y1="33.6" x2="27.2" y2="57.6" />
              <line x1="65" y1="33.6" x2="102.8" y2="57.6" />
              <line x1="27.2" y1="57.6" x2="27.2" y2="103.8" />
              <line x1="102.8" y1="57.6" x2="102.8" y2="103.8" />
              <line x1="27.2" y1="103.8" x2="65" y2="128.4" />
              <line x1="102.8" y1="103.8" x2="65" y2="128.4" />
              <line x1="27.2" y1="57.6" x2="102.8" y2="103.8" />
              <line x1="102.8" y1="57.6" x2="27.2" y2="103.8" />
            </g>
            <g fill="#0f1115" stroke="#aca696" strokeWidth="5">
              <circle cx="65" cy="2" r="5" />
              <circle cx="2" cy="42" r="5" />
              <circle cx="128" cy="42" r="5" />
              <circle cx="65" cy="33.6" r="5" />
              <circle cx="65" cy="128.4" r="5" />
              <circle cx="2" cy="119" r="5" />
              <circle cx="128" cy="119" r="5" />
              <circle cx="65" cy="160" r="5" />
            </g>
          </svg>
        </div>
      </div>

      <h2
        className="mb-2 text-xl font-semibold tracking-tight text-ivory"
        style={{
          opacity: msgVisible ? 1 : 0,
          transition: "opacity 0.35s ease",
        }}
      >
        {MESSAGES[msgIndex]}
      </h2>
      <p className="text-sm text-slate-warm">This only happens once — we&apos;re indexing your full history.</p>

      {/* Progress bar */}
      <div className="mt-10 w-full max-w-xs">
        <div className="h-1 w-full overflow-hidden rounded-full bg-graphite">
          <div
            className="h-full rounded-full"
            style={{
              width: `${displayPct}%`,
              background: "linear-gradient(90deg, #7d8fa3 0%, #b0b8c4 100%)",
              transition: displayPct === 0
                ? "none"
                : displayPct <= 85
                ? "width 12s cubic-bezier(0.05, 0.8, 0.2, 1)"
                : "width 0.6s ease-out",
              boxShadow: "0 0 8px rgba(176,184,196,0.3)",
            }}
            onTransitionEnd={() => {
              if (displayPct >= 85) onComplete();
            }}
          />
        </div>
      </div>
    </div>
  );
}
