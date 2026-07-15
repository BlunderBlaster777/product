// Shared class-string primitives for the dark "Luminary" app theme, reused
// across dashboard/account/alerts/settings/login/pricing pages so the
// glass-panel look and button styling stay consistent without per-page
// re-derivation. Unlike the landing page's pill-shaped marketing buttons,
// these skip transform-on-hover motion — this is a tool people check
// repeatedly, not a one-time pitch.

export const CARD = "rounded-2xl border border-panel-border bg-panel backdrop-blur-xl";

export const BUTTON_PRIMARY =
  "inline-flex items-center justify-center rounded-xl bg-gradient-to-br from-silver to-slate-light px-4 py-2.5 text-sm font-medium text-app-bg-deep transition-colors hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed";

export const BUTTON_SECONDARY =
  "inline-flex items-center justify-center rounded-xl border border-panel-border px-4 py-2.5 text-sm font-medium text-ivory-muted transition-colors hover:bg-white/5 hover:border-panel-border-strong disabled:opacity-50 disabled:cursor-not-allowed";

export const BUTTON_DANGER =
  "inline-flex items-center justify-center rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-2.5 text-sm font-medium text-red-300 transition-colors hover:bg-red-500/15 disabled:opacity-50 disabled:cursor-not-allowed";
