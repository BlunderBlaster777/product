"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
    // ChunkLoadError = stale chunk manifest after a deploy. Hard-reload once to fetch fresh chunks.
    if (error?.name === "ChunkLoadError" || error?.message?.includes("Loading chunk")) {
      const reloadKey = `chunk-reload-${Date.now().toString().slice(0, -3)}`; // 1-second bucket
      if (!sessionStorage.getItem(reloadKey)) {
        sessionStorage.setItem(reloadKey, "1");
        window.location.reload();
      }
    }
  }, [error]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 text-center sm:px-6 lg:px-8">
      <p className="text-xs font-medium uppercase tracking-[0.3em] text-slate-warm">Error</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ivory sm:text-4xl">Something went wrong</h1>
      <p className="mt-3 max-w-md text-sm leading-6 text-slate-light">
        An unexpected error occurred. Try again, or head back to the homepage if it keeps happening.
      </p>
      <div className="mt-8 flex items-center gap-3">
        <button
          type="button"
          onClick={reset}
          className="inline-flex items-center justify-center rounded-xl bg-gradient-to-br from-silver to-slate-light px-5 py-2.5 text-sm font-medium text-app-bg-deep transition-colors hover:brightness-110"
        >
          Try again
        </button>
        <Link
          href="/"
          className="inline-flex items-center justify-center rounded-xl border border-panel-border px-5 py-2.5 text-sm font-medium text-ivory transition-colors hover:bg-white/5"
        >
          Back to home
        </Link>
      </div>
    </main>
  );
}
