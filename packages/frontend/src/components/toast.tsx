"use client";

export function Toast({
  tone = "info",
  message,
  onDismiss,
}: {
  tone?: "info" | "success" | "error";
  message: string;
  onDismiss?: () => void;
}) {
  const toneClass =
    tone === "success"
      ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
      : tone === "error"
        ? "border-red-500/25 bg-red-500/10 text-red-300"
        : "border-panel-border bg-panel-solid text-ivory-muted";

  return (
    <div
      role="status"
      aria-live="polite"
      className={`mb-6 flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm backdrop-blur-xl ${toneClass}`}
    >
      <p>{message}</p>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="rounded-md px-2 py-1 text-xs font-medium text-current/70 hover:bg-white/5 hover:text-current"
        >
          Dismiss
        </button>
      )}
    </div>
  );
}