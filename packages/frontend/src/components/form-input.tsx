import type { InputHTMLAttributes, ReactNode } from "react";

interface FormInputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string | null;
  rightAdornment?: ReactNode;
}

export function FormInput({ label, hint, error, id, className = "", rightAdornment, ...props }: FormInputProps) {
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;

  return (
    <label htmlFor={id} className="block">
      <span className="mb-1.5 block text-xs font-medium text-slate-light">{label}</span>
      <div className="relative">
        <input
          id={id}
          aria-describedby={describedBy}
          className={`w-full rounded-xl border bg-panel-solid px-3 py-2.5 text-sm text-ivory outline-none transition-shadow placeholder:text-slate-warm ${
            error
              ? "border-red-500/30 bg-red-950/20 focus:border-red-400/50 focus:ring-2 focus:ring-red-500/15"
              : "border-panel-border focus:border-panel-border-strong focus:ring-2 focus:ring-silver/15"
          } ${rightAdornment ? "pr-11" : ""} ${className}`}
          {...props}
        />
        {rightAdornment && <div className="pointer-events-none absolute inset-y-0 right-3 flex items-center">{rightAdornment}</div>}
      </div>
      {hint && !error && (
        <span id={`${id}-hint`} className="mt-1 block text-xs text-slate-warm">
          {hint}
        </span>
      )}
      {error && (
        <span id={`${id}-error`} className="mt-1 block text-xs text-red-400">
          {error}
        </span>
      )}
    </label>
  );
}