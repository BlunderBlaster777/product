"use client";

import { useState, useEffect, useRef } from "react";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { AccountProfile, AccountWallet } from "@/lib/types";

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

function Input({ value, onChange, placeholder, type = "text", disabled = false }: {
  value: string;
  onChange?: (v: string) => void;
  placeholder?: string;
  type?: string;
  disabled?: boolean;
}) {
  return (
    <input
      type={type}
      value={value}
      onChange={onChange ? (e) => onChange(e.target.value) : undefined}
      placeholder={placeholder}
      disabled={disabled}
      className="w-full rounded-lg border border-[#e2e8f0] bg-white px-3 py-2 text-sm text-gray-800 placeholder:text-gray-300 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-gray-50 disabled:text-gray-400"
    />
  );
}

function Badge({ children, color = "gray" }: { children: React.ReactNode; color?: "gray" | "blue" | "green" | "amber" }) {
  const colors = {
    gray: "bg-gray-100 text-gray-600",
    blue: "bg-blue-50 text-blue-700",
    green: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${colors[color]}`}>
      {children}
    </span>
  );
}

function Toast({ msg, ok }: { msg: string; ok: boolean }) {
  return (
    <div className={`fixed bottom-6 right-6 z-50 rounded-xl px-4 py-3 text-sm font-medium shadow-lg ${ok ? "bg-emerald-600 text-white" : "bg-red-600 text-white"}`}>
      {msg}
    </div>
  );
}

function shortAddr(addr: string) {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export default function AccountPage() {
  const { account, refresh } = useAuth();

  // Profile form
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [bio, setBio] = useState("");
  const [timezone, setTimezone] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [saving, setSaving] = useState(false);

  // Wallet management
  const [newWallet, setNewWallet] = useState("");
  const [addingWallet, setAddingWallet] = useState(false);
  const [syncingWallet, setSyncingWallet] = useState<string | null>(null);

  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = (msg: string, ok: boolean) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ msg, ok });
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    if (!account) return;
    setDisplayName(account.display_name ?? "");
    setUsername(account.username ?? "");
    setEmail(account.email ?? "");
    setBio(account.bio ?? "");
    setTimezone(account.timezone ?? "");
    setWebsiteUrl(account.website_url ?? "");
  }, [account]);

  const saveProfile = async () => {
    setSaving(true);
    try {
      await api.patch("/api/me/profile", { display_name: displayName, username, email, bio, timezone, website_url: websiteUrl }, true);
      await refresh();
      showToast("Profile saved", true);
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : "Failed to save", false);
    } finally {
      setSaving(false);
    }
  };

  const addWallet = async () => {
    if (!newWallet.trim() || !account) return;
    setAddingWallet(true);
    try {
      await api.post("/api/wallets", { wallet_address: newWallet.trim() }, true);
      setNewWallet("");
      await refresh();
      showToast("Wallet added", true);
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : "Failed to add wallet", false);
    } finally {
      setAddingWallet(false);
    }
  };

  const syncWallet = async (walletAddress: string) => {
    setSyncingWallet(walletAddress);
    try {
      await api.post(`/api/wallets/${walletAddress}/sync`, undefined, true);
      showToast("Sync started", true);
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : "Sync failed", false);
    } finally {
      setSyncingWallet(null);
    }
  };

  if (!account) return null;

  const plan = account.effective_plan;
  const wallets: AccountWallet[] = account.wallets ?? [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">Account</h1>
        <Badge color={plan.code === "free" ? "gray" : plan.code === "pro" ? "blue" : "amber"}>
          {plan.name} plan
        </Badge>
      </div>

      {/* Profile */}
      <Card>
        <SectionHeader title="Profile" subtitle="Your public-facing information" />
        <div className="space-y-5 px-6 py-5">
          <Field label="Display name">
            <Input value={displayName} onChange={setDisplayName} placeholder="Your name" />
          </Field>
          <Field label="Username">
            <Input value={username} onChange={setUsername} placeholder="username" />
          </Field>
          <Field label="Email">
            <div className="flex items-center gap-2">
              <Input value={email} onChange={setEmail} placeholder="you@example.com" type="email" />
              {account.email_verified_at
                ? <Badge color="green">Verified</Badge>
                : <Badge color="amber">Unverified</Badge>}
            </div>
          </Field>
          <Field label="Bio">
            <textarea
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="A short bio..."
              rows={2}
              className="w-full rounded-lg border border-[#e2e8f0] bg-white px-3 py-2 text-sm text-gray-800 placeholder:text-gray-300 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </Field>
          <Field label="Website">
            <Input value={websiteUrl} onChange={setWebsiteUrl} placeholder="https://yoursite.com" />
          </Field>
          <Field label="Timezone">
            <Input value={timezone} onChange={setTimezone} placeholder="America/New_York" />
          </Field>
          <div className="flex justify-end pt-1">
            <button
              onClick={saveProfile}
              disabled={saving}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save profile"}
            </button>
          </div>
        </div>
      </Card>

      {/* Wallets */}
      <Card>
        <SectionHeader
          title="Linked Wallets"
          subtitle={`${wallets.length} / ${plan.walletLimit} wallets on ${plan.name} plan`}
        />
        <div className="divide-y divide-[#f8f9fb]">
          {wallets.length === 0 && (
            <p className="px-6 py-5 text-sm text-gray-400">No wallets linked yet.</p>
          )}
          {wallets.map((w) => (
            <div key={w.id} className="flex items-center justify-between px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0052ff]/10 text-xs font-bold text-[#0052ff]">
                  B
                </div>
                <div>
                  <p className="font-mono text-sm font-medium text-gray-800">{shortAddr(w.wallet_address)}</p>
                  <p className="text-xs text-gray-400">{w.wallet_address}</p>
                </div>
                {w.is_primary ? <Badge color="blue">Primary</Badge> : null}
              </div>
              <button
                onClick={() => syncWallet(w.wallet_address)}
                disabled={syncingWallet === w.wallet_address}
                className="rounded-lg border border-[#e2e8f0] px-3 py-1.5 text-xs font-semibold text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-50"
              >
                {syncingWallet === w.wallet_address ? "Syncing…" : "Sync now"}
              </button>
            </div>
          ))}
        </div>
        {wallets.length < plan.walletLimit && (
          <div className="border-t border-[#f0f2f5] px-6 py-4">
            <p className="mb-2.5 text-xs font-medium text-gray-500">Add a wallet (Base chain)</p>
            <div className="flex gap-2">
              <input
                value={newWallet}
                onChange={(e) => setNewWallet(e.target.value)}
                placeholder="0x..."
                className="flex-1 rounded-lg border border-[#e2e8f0] px-3 py-2 font-mono text-sm text-gray-800 placeholder:text-gray-300 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                onKeyDown={(e) => e.key === "Enter" && addWallet()}
              />
              <button
                onClick={addWallet}
                disabled={addingWallet || !newWallet.trim()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
              >
                {addingWallet ? "Adding…" : "Add"}
              </button>
            </div>
          </div>
        )}
      </Card>

      {/* Plan info */}
      <Card>
        <SectionHeader title="Subscription" />
        <div className="grid grid-cols-2 gap-4 px-6 py-5 sm:grid-cols-4">
          {[
            { label: "Plan", value: plan.name },
            { label: "Wallets", value: `${wallets.length} / ${plan.walletLimit}` },
            { label: "Alerts", value: plan.alertsEnabled ? "Enabled" : "Disabled" },
            { label: "Full PnL", value: plan.fullPnlEnabled ? "Enabled" : "Disabled" },
          ].map(({ label, value }) => (
            <div key={label}>
              <p className="text-xs font-medium uppercase tracking-wide text-gray-400">{label}</p>
              <p className="mt-1 text-sm font-semibold text-gray-800">{value}</p>
            </div>
          ))}
        </div>
        {plan.code === "free" && (
          <div className="border-t border-[#f0f2f5] px-6 py-4">
            <a href="/pricing" className="text-sm font-semibold text-blue-600 hover:underline">
              Upgrade to Pro →
            </a>
          </div>
        )}
      </Card>

      {toast && <Toast msg={toast.msg} ok={toast.ok} />}
    </div>
  );
}
