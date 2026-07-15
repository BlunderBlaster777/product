"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { api, ApiError } from "@/lib/api";
import { FormInput } from "@/components/form-input";
import { LandingNav } from "@/components/landing/nav";
import { validateEmail, validateOptionalWalletAddress, validatePassword, validateUsername } from "@/lib/validation";

type AuthMode = "login" | "register" | "forgot";

export default function LoginPage() {
  const { account, loading, login, register } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>("login");
  const [identifier, setIdentifier] = useState("");
  const [username, setUsername] = useState("");
  const [primaryWalletAddress, setPrimaryWalletAddress] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string | null>>({});

  useEffect(() => {
    if (!loading && account) router.replace("/dashboard");
  }, [loading, account, router]);

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
    setError(null);
    setMessage(null);
    setFieldErrors({});
    if (nextMode !== "register") {
      setUsername("");
      setPrimaryWalletAddress("");
    }
    if (nextMode === "forgot") {
      setPassword("");
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);

    const nextFieldErrors: Record<string, string | null> = {};
    if (mode === "login") {
      nextFieldErrors.identifier = identifier.trim() ? null : "Email or username is required.";
      nextFieldErrors.password = validatePassword(password);
    } else if (mode === "register") {
      nextFieldErrors.identifier = validateEmail(identifier);
      nextFieldErrors.username = validateUsername(username);
      nextFieldErrors.primaryWalletAddress = validateOptionalWalletAddress(primaryWalletAddress, "Primary wallet");
      nextFieldErrors.password = validatePassword(password);
    } else {
      nextFieldErrors.identifier = validateEmail(identifier);
    }
    setFieldErrors(nextFieldErrors);
    if (Object.values(nextFieldErrors).some(Boolean)) return;

    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(identifier, password);
        router.replace("/dashboard");
      } else if (mode === "register") {
        await register(identifier, password, username, primaryWalletAddress || undefined);
        router.replace("/dashboard");
      } else {
        const response = await api.post<{ message: string }>("/api/auth/forgot-password", { email: identifier });
        setMessage(response.message ?? "If that email is registered, a password reset link has been sent.");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex-1 bg-white/5 px-4 pb-10 pt-32 sm:px-6 lg:px-8">
      <LandingNav />
      <div className="mx-auto flex min-h-[calc(100vh-12rem)] max-w-md flex-col items-center justify-center">
        <div className="w-full rounded-2xl border border-panel-border bg-panel p-6 backdrop-blur-xl sm:p-8">
          <h2 className="text-lg font-semibold tracking-tight text-ivory">
            {mode === "login" ? "Welcome back" : mode === "register" ? "Create your account" : "Recover access"}
          </h2>
          <p className="mb-6 mt-1 text-sm text-slate-light">
            {mode === "forgot"
              ? "Enter the account email and we will send a reset link if it exists."
              : "Sign in to the dashboard or register a new account."}
          </p>

          {mode !== "forgot" ? (
            <div className="mb-6 flex gap-1 rounded-xl bg-panel-solid p-1 text-sm">
              <button
                type="button"
                className={`flex-1 rounded-lg px-3 py-2 transition-colors ${
                  mode === "login" ? "bg-graphite-soft font-medium text-ivory shadow-sm" : "text-slate-light hover:text-ivory-muted"
                }`}
                onClick={() => switchMode("login")}
              >
                Log in
              </button>
              <button
                type="button"
                className={`flex-1 rounded-lg px-3 py-2 transition-colors ${
                  mode === "register" ? "bg-graphite-soft font-medium text-ivory shadow-sm" : "text-slate-light hover:text-ivory-muted"
                }`}
                onClick={() => switchMode("register")}
              >
                Register
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => switchMode("login")} className="mb-6 text-sm font-medium text-slate-light hover:text-ivory">
              Back to login
            </button>
          )}

          <form onSubmit={onSubmit} className="space-y-4">
            <FormInput
              id="identifier"
              label={mode === "login" ? "Email or username" : "Email"}
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              autoComplete={mode === "login" ? "username" : "email"}
              error={fieldErrors.identifier}
              required
            />

            {mode === "register" && (
              <>
                <FormInput
                  id="username"
                  label="Username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  hint="3-24 lowercase characters, numbers, or underscores."
                  error={fieldErrors.username}
                  required
                />
                <FormInput
                  id="primary-wallet"
                  label="Primary wallet"
                  value={primaryWalletAddress}
                  onChange={(e) => setPrimaryWalletAddress(e.target.value)}
                  hint="Optional. If set, this becomes your first linked wallet and counts against your plan limit."
                  error={fieldErrors.primaryWalletAddress}
                  autoComplete="off"
                />
              </>
            )}

            {mode !== "forgot" && (
              <FormInput
                id="password"
                label="Password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                error={fieldErrors.password}
                hint={mode === "register" ? "At least 8 characters." : undefined}
                required
              />
            )}

            {message && <p className="text-sm text-emerald-300">{message}</p>}
            {error && <p className="text-sm text-red-400">{error}</p>}
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-gradient-to-br from-silver to-slate-light px-3 py-2.5 text-sm font-medium text-app-bg-deep transition-colors hover:brightness-110 disabled:opacity-50"
            >
              {submitting ? "Working..." : mode === "login" ? "Log in" : mode === "register" ? "Create account" : "Send reset link"}
            </button>
          </form>

          {mode === "login" && (
            <div className="mt-4 text-right">
              <button type="button" onClick={() => switchMode("forgot")} className="text-sm font-medium text-slate-light hover:text-ivory">
                Forgot your password?
              </button>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
