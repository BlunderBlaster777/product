"use client";

import { useState, useRef } from "react";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl border border-[#e8eaf0] bg-white shadow-[0_1px_4px_rgba(0,0,0,0.06)] ${className}`}>
      {children}
    </div>
  );
}

function SectionHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="border-b border-[#f0f2f5] px-6 py-4">
      <p className="font-semibold text-gray-800">{title}</p>
      {subtitle && <p className="mt-0.5 text-xs text-gray-400">{subtitle}</p>}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-3 items-start gap-4">
      <label className="pt-2 text-sm font-medium text-gray-500">{label}</label>
      <div className="col-span-2">{children}</div>
    </div>
  );
}

function PasswordInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-lg border border-[#e2e8f0] bg-white px-3 py-2 pr-10 text-sm text-gray-800 placeholder:text-gray-300 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 hover:text-gray-600"
      >
        {show ? "Hide" : "Show"}
      </button>
    </div>
  );
}

function Toast({ msg, ok }: { msg: string; ok: boolean }) {
  return (
    <div className={`fixed bottom-6 right-6 z-50 rounded-xl px-4 py-3 text-sm font-medium shadow-lg ${ok ? "bg-emerald-600 text-white" : "bg-red-600 text-white"}`}>
      {msg}
    </div>
  );
}

export default function SecurityPage() {
  const { account } = useAuth();

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);

  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = (msg: string, ok: boolean) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ msg, ok });
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  };

  const changePassword = async () => {
    if (!next || next !== confirm) {
      showToast("New passwords do not match", false);
      return;
    }
    if (next.length < 8) {
      showToast("Password must be at least 8 characters", false);
      return;
    }
    setSaving(true);
    try {
      await api.post("/api/me/password", { current_password: current, new_password: next }, true);
      setCurrent("");
      setNext("");
      setConfirm("");
      showToast("Password updated", true);
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : "Failed to update password", false);
    } finally {
      setSaving(false);
    }
  };

  if (!account) return null;

  const isPasswordAuth = account.auth_mode === "password" || account.auth_mode === "hybrid";

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900">Security</h1>

      {/* Password */}
      <Card>
        <SectionHeader title="Change Password" subtitle="Use a strong, unique password" />
        {!isPasswordAuth ? (
          <p className="px-6 py-5 text-sm text-gray-400">
            Your account uses wallet authentication and doesn&apos;t have a password set.
          </p>
        ) : (
          <div className="space-y-5 px-6 py-5">
            <Field label="Current password">
              <PasswordInput value={current} onChange={setCurrent} placeholder="Current password" />
            </Field>
            <Field label="New password">
              <PasswordInput value={next} onChange={setNext} placeholder="New password (min 8 chars)" />
            </Field>
            <Field label="Confirm password">
              <PasswordInput value={confirm} onChange={setConfirm} placeholder="Confirm new password" />
            </Field>
            <div className="flex justify-end pt-1">
              <button
                onClick={changePassword}
                disabled={saving || !current || !next || !confirm}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
              >
                {saving ? "Updating…" : "Update password"}
              </button>
            </div>
          </div>
        )}
      </Card>

      {/* Session info */}
      <Card>
        <SectionHeader title="Session" />
        <div className="px-6 py-5">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-gray-400">Auth mode</p>
              <p className="mt-1 text-sm font-semibold capitalize text-gray-800">{account.auth_mode ?? "—"}</p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-gray-400">Member since</p>
              <p className="mt-1 text-sm font-semibold text-gray-800">
                {new Date(account.created_at * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-gray-400">Telegram</p>
              <p className="mt-1 text-sm font-semibold text-gray-800">
                {account.telegram_chat_id ? "Connected" : "Not connected"}
              </p>
            </div>
          </div>
          <div className="mt-5 border-t border-[#f0f2f5] pt-4">
            <button
              onClick={() => {
                localStorage.removeItem("defi_alert_session_token");
                window.location.href = "/login";
              }}
              className="rounded-lg border border-red-200 px-4 py-2 text-sm font-semibold text-red-600 transition-colors hover:bg-red-50"
            >
              Sign out
            </button>
          </div>
        </div>
      </Card>

      {toast && <Toast msg={toast.msg} ok={toast.ok} />}
    </div>
  );
}
