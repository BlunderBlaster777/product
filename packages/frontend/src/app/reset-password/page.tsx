"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { FormInput } from "@/components/form-input";
import { LandingNav } from "@/components/landing/nav";
import { validatePassword } from "@/lib/validation";

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<ResetPasswordLoading />}>
      <ResetPasswordContent />
    </Suspense>
  );
}

function ResetPasswordLoading() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-white/5 px-4 pb-10 pt-32 sm:px-6 lg:px-8">
      <LandingNav />
      <div className="w-full max-w-md rounded-2xl border border-panel-border bg-panel p-6 backdrop-blur-xl sm:p-8">
        <p className="text-sm text-slate-light">Checking reset link…</p>
      </div>
    </main>
  );
}

function ResetPasswordContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [status, setStatus] = useState<"checking" | "ready" | "invalid" | "done">(token ? "checking" : "invalid");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(token ? null : "A reset token is required.");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) return;

    let cancelled = false;
    void api
      .get<{ valid: boolean; expires_at: number }>(`/api/auth/reset-password/${token}`)
      .then(() => {
        if (!cancelled) setStatus("ready");
      })
      .catch((err) => {
        if (cancelled) return;
        setStatus("invalid");
        setError(err instanceof ApiError ? err.message : "This reset link is invalid or has expired.");
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const passwordError = validatePassword(password);
    if (passwordError) {
      setError(passwordError);
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await api.post("/api/auth/reset-password", { token, password });
      setStatus("done");
      setMessage("Password reset complete. You can log in with the new password now.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to reset password.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-white/5 px-4 pb-10 pt-32 sm:px-6 lg:px-8">
      <LandingNav />
      <div className="w-full max-w-md rounded-2xl border border-panel-border bg-panel p-6 backdrop-blur-xl sm:p-8">
        <h1 className="text-xl font-semibold tracking-tight text-ivory">Reset password</h1>
        <p className="mt-1 text-sm text-slate-light">Use the link from your email to set a fresh account password.</p>

        {status === "checking" && <p className="mt-6 text-sm text-slate-light">Checking reset link…</p>}

        {status === "invalid" && (
          <div className="mt-6 space-y-4">
            <p className="text-sm text-red-400">{error}</p>
            <Link href="/" className="text-sm font-medium text-ivory-muted hover:text-ivory">
              Back to login
            </Link>
          </div>
        )}

        {status === "ready" && (
          <form onSubmit={onSubmit} className="mt-6 space-y-4">
            <FormInput id="reset-password" label="New password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} hint="At least 8 characters." required />
            <FormInput id="reset-confirm-password" label="Confirm password" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required />
            {error && <p className="text-sm text-red-400">{error}</p>}
            <button disabled={submitting} className="w-full rounded-xl bg-gradient-to-br from-silver to-slate-light px-3 py-2.5 text-sm font-medium text-app-bg-deep transition-colors hover:brightness-110 disabled:opacity-50">
              {submitting ? "Updating..." : "Set new password"}
            </button>
          </form>
        )}

        {status === "done" && (
          <div className="mt-6 space-y-4">
            <p className="text-sm text-emerald-300">{message}</p>
            <Link href="/" className="text-sm font-medium text-ivory-muted hover:text-ivory">
              Return to login
            </Link>
          </div>
        )}
      </div>
    </main>
  );
}