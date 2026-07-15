"use client";

import { useState, useEffect, useRef } from "react";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { AlertRulesResponse, AlertHistoryResponse, DashboardResponse } from "@/lib/types";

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

function SeverityBadge({ severity }: { severity: string }) {
  const s = severity.toLowerCase();
  const cls =
    s === "critical" ? "bg-red-50 text-red-700" :
    s === "warning"  ? "bg-amber-50 text-amber-700" :
                       "bg-blue-50 text-blue-700";
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium capitalize ${cls}`}>
      {severity}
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

function fmtTs(ts: number) {
  return new Date(ts * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

const ALERT_TYPES = [
  { value: "health_factor_below", label: "Health factor below" },
  { value: "collateral_below_usd", label: "Collateral below ($)" },
  { value: "debt_above_usd", label: "Debt above ($)" },
];

const PROTOCOLS = ["aave", "morpho", "compound"];

export default function AlertsPage() {
  const { account } = useAuth();

  const [rules, setRules] = useState<AlertRulesResponse["rows"]>([]);
  const [history, setHistory] = useState<AlertHistoryResponse["rows"]>([]);
  const [monitoredWallets, setMonitoredWallets] = useState<DashboardResponse["monitored_wallets"]>([]);
  const [loading, setLoading] = useState(true);

  // New rule form
  const [form, setForm] = useState({
    monitored_wallet_id: "",
    protocol: "aave",
    alert_type: "health_factor_below",
    threshold_value: "",
    severity: "warning",
    delivery: "email",
  });
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = (msg: string, ok: boolean) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ msg, ok });
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  };

  const load = async () => {
    if (!account?.id) return;
    try {
      const [r, h, d] = await Promise.all([
        api.get<AlertRulesResponse>(`/api/accounts/${account.id}/alerts/rules`, true),
        api.get<AlertHistoryResponse>(`/api/accounts/${account.id}/alerts/history`, true),
        api.get<DashboardResponse>(`/api/accounts/${account.id}/dashboard`, true),
      ]);
      setRules(r.rows);
      setHistory(h.rows);
      setMonitoredWallets(d.monitored_wallets);
      if (!form.monitored_wallet_id && d.monitored_wallets.length > 0) {
        setForm((f) => ({ ...f, monitored_wallet_id: d.monitored_wallets[0].id }));
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [account?.id]);

  const createRule = async () => {
    if (!account?.id || !form.monitored_wallet_id || !form.threshold_value) return;
    setCreating(true);
    try {
      await api.post(`/api/accounts/${account.id}/alerts/rules`, {
        monitored_wallet_id: form.monitored_wallet_id,
        protocol: form.protocol,
        alert_type: form.alert_type,
        threshold_value: Number(form.threshold_value),
        severity: form.severity,
        delivery: form.delivery,
      }, true);
      showToast("Alert rule created", true);
      await load();
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : "Failed to create rule", false);
    } finally {
      setCreating(false);
    }
  };

  const deleteRule = async (ruleId: string) => {
    if (!account?.id) return;
    setDeleting(ruleId);
    try {
      await api.del(`/api/accounts/${account.id}/alerts/rules/${ruleId}`, true);
      showToast("Rule deleted", true);
      setRules((rs) => rs.filter((r) => r.id !== ruleId));
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : "Failed to delete", false);
    } finally {
      setDeleting(null);
    }
  };

  if (!account) return null;

  const planCode = account.effective_plan?.code ?? "free";
  const alertsEnabled = account.effective_plan?.alertsEnabled ?? false;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900">Alerts</h1>

      {!alertsEnabled && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-800">
          Alerts are not available on the <strong>{planCode}</strong> plan.{" "}
          <a href="/pricing" className="font-semibold underline">Upgrade to Pro →</a>
        </div>
      )}

      {/* Create rule */}
      <Card>
        <SectionHeader title="Create Alert Rule" subtitle="Get notified when a health metric crosses a threshold" />
        <div className="grid gap-4 px-6 py-5 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">Wallet</label>
            <select
              value={form.monitored_wallet_id}
              onChange={(e) => setForm((f) => ({ ...f, monitored_wallet_id: e.target.value }))}
              disabled={!alertsEnabled || monitoredWallets.length === 0}
              className="w-full rounded-lg border border-[#e2e8f0] bg-white px-3 py-2 text-sm text-gray-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-gray-50 disabled:text-gray-400"
            >
              {monitoredWallets.length === 0 && <option value="">No wallets — add one in Account</option>}
              {monitoredWallets.map((w) => (
                <option key={w.id} value={w.id}>{shortAddr(w.target_wallet)}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">Protocol</label>
            <select
              value={form.protocol}
              onChange={(e) => setForm((f) => ({ ...f, protocol: e.target.value }))}
              disabled={!alertsEnabled}
              className="w-full rounded-lg border border-[#e2e8f0] bg-white px-3 py-2 text-sm text-gray-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-gray-50 disabled:text-gray-400"
            >
              {PROTOCOLS.map((p) => <option key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)}</option>)}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">Alert type</label>
            <select
              value={form.alert_type}
              onChange={(e) => setForm((f) => ({ ...f, alert_type: e.target.value }))}
              disabled={!alertsEnabled}
              className="w-full rounded-lg border border-[#e2e8f0] bg-white px-3 py-2 text-sm text-gray-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-gray-50 disabled:text-gray-400"
            >
              {ALERT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">Threshold value</label>
            <input
              type="number"
              value={form.threshold_value}
              onChange={(e) => setForm((f) => ({ ...f, threshold_value: e.target.value }))}
              placeholder="e.g. 1.5"
              disabled={!alertsEnabled}
              className="w-full rounded-lg border border-[#e2e8f0] bg-white px-3 py-2 text-sm text-gray-800 placeholder:text-gray-300 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-gray-50"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">Severity</label>
            <select
              value={form.severity}
              onChange={(e) => setForm((f) => ({ ...f, severity: e.target.value }))}
              disabled={!alertsEnabled}
              className="w-full rounded-lg border border-[#e2e8f0] bg-white px-3 py-2 text-sm text-gray-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-gray-50 disabled:text-gray-400"
            >
              <option value="info">Info</option>
              <option value="warning">Warning</option>
              <option value="critical">Critical</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">Delivery</label>
            <select
              value={form.delivery}
              onChange={(e) => setForm((f) => ({ ...f, delivery: e.target.value }))}
              disabled={!alertsEnabled}
              className="w-full rounded-lg border border-[#e2e8f0] bg-white px-3 py-2 text-sm text-gray-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-gray-50 disabled:text-gray-400"
            >
              <option value="email">Email</option>
              <option value="telegram">Telegram</option>
              <option value="email+telegram">Email + Telegram</option>
            </select>
          </div>
        </div>
        <div className="border-t border-[#f0f2f5] px-6 py-4">
          <button
            onClick={createRule}
            disabled={!alertsEnabled || creating || !form.monitored_wallet_id || !form.threshold_value}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-40"
          >
            {creating ? "Creating…" : "Create rule"}
          </button>
        </div>
      </Card>

      {/* Active rules */}
      <Card>
        <SectionHeader title="Active Rules" subtitle={`${rules.length} rule${rules.length !== 1 ? "s" : ""}`} />
        {loading ? (
          <p className="px-6 py-5 text-sm text-gray-400">Loading…</p>
        ) : rules.length === 0 ? (
          <p className="px-6 py-5 text-sm text-gray-400">No alert rules yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#f0f2f5]">
                  <th className="py-2.5 pl-6 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Wallet</th>
                  <th className="py-2.5 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Protocol</th>
                  <th className="py-2.5 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Type</th>
                  <th className="py-2.5 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Threshold</th>
                  <th className="py-2.5 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Severity</th>
                  <th className="py-2.5 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Delivery</th>
                  <th className="py-2.5 pr-6 text-right text-xs font-semibold uppercase tracking-wide text-gray-400" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f8f9fb]">
                {rules.map((r) => (
                  <tr key={r.id} className="hover:bg-[#f8f9fb]">
                    <td className="py-3 pl-6 pr-3 font-mono text-gray-700">{shortAddr(r.target_wallet)}</td>
                    <td className="py-3 pr-3 capitalize text-gray-700">{r.protocol}</td>
                    <td className="py-3 pr-3 text-gray-600">{ALERT_TYPES.find((t) => t.value === r.alert_type)?.label ?? r.alert_type}</td>
                    <td className="py-3 pr-3 tabular-nums text-gray-700">{r.threshold_value}</td>
                    <td className="py-3 pr-3"><SeverityBadge severity={r.severity} /></td>
                    <td className="py-3 pr-3 text-gray-600">{r.delivery}</td>
                    <td className="py-3 pr-6 text-right">
                      <button
                        onClick={() => deleteRule(r.id)}
                        disabled={deleting === r.id}
                        className="text-xs text-red-500 hover:text-red-700 disabled:opacity-50"
                      >
                        {deleting === r.id ? "Deleting…" : "Delete"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Alert history */}
      <Card>
        <SectionHeader title="Alert History" subtitle="Last 20 triggered alerts" />
        {loading ? (
          <p className="px-6 py-5 text-sm text-gray-400">Loading…</p>
        ) : history.length === 0 ? (
          <p className="px-6 py-5 text-sm text-gray-400">No alerts triggered yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#f0f2f5]">
                  <th className="py-2.5 pl-6 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Time</th>
                  <th className="py-2.5 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Wallet</th>
                  <th className="py-2.5 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Protocol</th>
                  <th className="py-2.5 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Type</th>
                  <th className="py-2.5 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Value</th>
                  <th className="py-2.5 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Severity</th>
                  <th className="py-2.5 pr-6 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Via</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f8f9fb]">
                {history.map((h) => (
                  <tr key={h.id} className="hover:bg-[#f8f9fb]">
                    <td className="py-3 pl-6 pr-3 text-gray-500">{fmtTs(h.triggered_at)}</td>
                    <td className="py-3 pr-3 font-mono text-gray-700">{shortAddr(h.target_wallet)}</td>
                    <td className="py-3 pr-3 capitalize text-gray-700">{h.protocol}</td>
                    <td className="py-3 pr-3 text-gray-600">{ALERT_TYPES.find((t) => t.value === h.alert_type)?.label ?? h.alert_type}</td>
                    <td className="py-3 pr-3 tabular-nums text-gray-700">{h.value_at_trigger ?? "—"}</td>
                    <td className="py-3 pr-3"><SeverityBadge severity={h.severity} /></td>
                    <td className="py-3 pr-6 text-gray-600">{h.delivered_via ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {toast && <Toast msg={toast.msg} ok={toast.ok} />}
    </div>
  );
}
