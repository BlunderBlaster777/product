"use client";

import { useState, useEffect, useMemo, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, ReferenceLine } from "recharts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { txUrl } from "@/lib/chains";
import type { LiquidityPositionHistoryResponse, LiquidityPnlRow, LiquidityPnlResponse } from "@/lib/types";

// ── Formatters ────────────────────────────────────────────────────────────────

function fmtUsd(v: number | null | undefined): string {
  if (v == null) return "—";
  return v.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtPct(v: number | null | undefined): string {
  if (v == null) return "—";
  return `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
}

function fmtDate(ts: number): string {
  return new Date(ts * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function shortAddr(addr: string): string {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

// ── Shared UI ─────────────────────────────────────────────────────────────────

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl border border-[#e8eaf0] bg-white shadow-[0_1px_4px_rgba(0,0,0,0.06)] ${className}`}>
      {children}
    </div>
  );
}

function CardHeader({ title, actions }: { title: string; actions?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between border-b border-[#f0f2f5] px-5 py-4">
      <p className="text-sm font-semibold text-gray-700">{title}</p>
      {actions}
    </div>
  );
}

function Stat({ label, value, sub, positive }: { label: string; value: string; sub?: string; positive?: boolean }) {
  return (
    <div className="px-5 py-4">
      <p className="mb-0.5 text-xs font-medium uppercase tracking-wide text-gray-400">{label}</p>
      <p className={`text-xl font-bold tabular-nums leading-tight ${positive === true ? "text-emerald-500" : positive === false ? "text-red-500" : "text-gray-900"}`}>
        {value}
      </p>
      {sub && <p className="mt-0.5 text-xs text-gray-400">{sub}</p>}
    </div>
  );
}

function StatusPill({ status, inRange }: { status: string; inRange: boolean | null }) {
  if (status !== "open") {
    return <span className="inline-flex items-center rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-500">Closed</span>;
  }
  if (inRange === true) {
    return <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">In range</span>;
  }
  if (inRange === false) {
    return <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700">Out of range</span>;
  }
  return <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700">Open</span>;
}

// ── History chart ─────────────────────────────────────────────────────────────

function PositionChart({ points }: { points: LiquidityPositionHistoryResponse["points"] }) {
  const data = useMemo(() =>
    points
      .filter((p) => p.position_value_usd != null)
      .map((p) => ({ ts: p.snapshot_at, value: p.position_value_usd, pnl: p.total_pnl_usd, il: p.impermanent_loss_usd })),
    [points]
  );

  const [mode, setMode] = useState<"value" | "pnl" | "il">("value");
  const color = mode === "pnl" ? "#10b981" : mode === "il" ? "#ef4444" : "#2563eb";
  const gradId = `pool-grad-${mode}`;

  const vals = data.map((d) => (mode === "value" ? d.value : mode === "pnl" ? d.pnl : d.il) as number | null).filter((v): v is number => v != null);
  const showZero = mode !== "value" && vals.some((v) => v < 0) && vals.some((v) => v > 0);
  const domain: [number | string, number | string] = mode !== "value"
    ? (() => { const abs = Math.max(...vals.map(Math.abs), 0.01); return [-abs * 1.15, abs * 1.15]; })()
    : ["auto", "auto"];

  const yFmt = (v: number) => {
    if (Math.abs(v) >= 1000) return `$${(v/1000).toFixed(1)}k`;
    return `$${v.toFixed(2)}`;
  };

  // Smart x-axis: ~5 evenly spaced ticks from unix timestamps
  const tickTs = useMemo(() => {
    const n = data.length;
    if (n <= 5) return new Set(data.map((d) => d.ts));
    const step = Math.floor(n / 4);
    const indices: number[] = [];
    for (let i = 0; i < n - 1; i += step) indices.push(i);
    indices.push(n - 1);
    return new Set([...new Set(indices)].map((i) => data[i].ts));
  }, [data]);

  const xFmt = (ts: number) => {
    if (!tickTs.has(ts)) return "";
    const d = new Date(ts * 1000);
    const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    return `${months[d.getUTCMonth()]} ${d.getUTCDate()}`;
  };

  return (
    <>
      <div className="flex gap-1 px-5 pb-2 pt-4">
        {(["value", "pnl", "il"] as const).map((m) => (
          <button
            key={m}
            onClick={() => setMode(m)}
            className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${mode === m ? "bg-gray-900 text-white" : "text-gray-500 hover:bg-gray-50"}`}
          >
            {m === "value" ? "Position value" : m === "pnl" ? "Total PnL" : "Imperm. loss"}
          </button>
        ))}
      </div>
      <div className="pb-3">
        {data.length >= 2 ? (
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity={0.18} />
                  <stop offset="75%" stopColor={color} stopOpacity={0.03} />
                  <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#f0f2f5" strokeDasharray="4 4" vertical={false} />
              {showZero && <ReferenceLine y={0} stroke="#d1d5db" strokeDasharray="3 3" />}
              <XAxis dataKey="ts" tick={{ fontSize: 11, fill: "#9ca3af" }} axisLine={false} tickLine={false} tickFormatter={xFmt} interval={0} />
              <YAxis domain={domain} tick={{ fontSize: 11, fill: "#9ca3af" }} axisLine={false} tickLine={false} width={62} tickFormatter={yFmt} tickCount={5} />
              <Tooltip
                contentStyle={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 10, fontSize: 12, boxShadow: "0 4px 12px rgba(0,0,0,0.08)" }}
                formatter={(v: unknown) => [v != null ? yFmt(v as number) : "—", mode === "value" ? "Position value" : mode === "pnl" ? "Total PnL" : "IL"] as [string, string]}
                labelFormatter={(ts: unknown) => fmtDate(Number(ts))}
                labelStyle={{ color: "#374151", fontWeight: 600, marginBottom: 2 }}
              />
              <Area type="monotone" dataKey={mode === "value" ? "value" : mode === "pnl" ? "pnl" : "il"} stroke={color} strokeWidth={2} fill={`url(#${gradId})`} dot={false} activeDot={{ r: 4, fill: color, strokeWidth: 2, stroke: "#fff" }} />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <div className="flex h-[220px] items-center justify-center text-sm text-gray-300">Not enough snapshot data</div>
        )}
      </div>
    </>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

function PoolDetailContent() {
  const { account } = useAuth();
  const params = useSearchParams();
  const positionId = params.get("position") ?? "";

  const [positionHistory, setPositionHistory] = useState<LiquidityPositionHistoryResponse | null>(null);
  const [position, setPosition] = useState<LiquidityPnlRow | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!account?.id || !positionId) return;
    setLoading(true);
    Promise.all([
      api.get<LiquidityPositionHistoryResponse>(`/api/accounts/${account.id}/pnl/liquidity/${positionId}/history`, true),
      api.get<LiquidityPnlResponse>(`/api/accounts/${account.id}/pnl/liquidity`, true),
    ]).then(([h, all]) => {
      setPositionHistory(h);
      setPosition(all.rows.find((r) => r.position_id === positionId) ?? null);
    }).catch(() => {}).finally(() => setLoading(false));
  }, [account?.id, positionId]);

  if (!account) return null;

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
      </div>
    );
  }

  if (!positionHistory?.available || !position) {
    return (
      <div className="py-16 text-center">
        <p className="text-base font-semibold text-gray-700">Position not found</p>
        <button onClick={() => window.history.back()} className="mt-4 rounded-lg border border-[#e2e8f0] px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50">
          ← Back
        </button>
      </div>
    );
  }

  const p = position;
  const pairLabel = `${(p.token0_symbol ?? "?").toUpperCase()}/${(p.token1_symbol ?? "?").toUpperCase()}`;
  const isCL = p.position_type === "cl";
  const isOpen = p.status === "open";

  const totalReturnPct = p.total_deposited_usd > 0 && p.total_pnl_usd != null
    ? (p.total_pnl_usd / p.total_deposited_usd) * 100
    : null;

  const events = positionHistory.events ?? [];

  return (
    <div className="space-y-5">
      {/* Back + title */}
      <div className="flex items-center gap-3">
        <button onClick={() => window.history.back()} className="rounded-lg border border-[#e2e8f0] px-3 py-1.5 text-sm font-medium text-gray-500 hover:bg-gray-50">
          ← Back
        </button>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-gray-900">{pairLabel}</h1>
            <StatusPill status={p.status} inRange={p.is_in_range} />
          </div>
          <p className="mt-0.5 text-xs text-gray-400 capitalize">{p.protocol} · {isCL ? "Concentrated" : "V2"} · {shortAddr(p.pool_address)}</p>
        </div>
      </div>

      {/* Stat bar — story: deposited → proceeds (withdrawals + fees) → PnL */}
      <Card>
        <div className="grid grid-cols-2 divide-x divide-[#f0f2f5] sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Total PnL" value={fmtUsd(p.total_pnl_usd)} sub={totalReturnPct != null ? fmtPct(totalReturnPct) : undefined} positive={p.total_pnl_usd != null ? p.total_pnl_usd >= 0 : undefined} />
          <Stat label="Deposited" value={fmtUsd(p.total_deposited_usd)} />
          <Stat label="Proceeds" value={fmtUsd(p.total_proceeds_usd)} sub={p.total_withdrawn_usd > 0 && p.total_fees_realized_usd > 0 ? `${fmtUsd(p.total_withdrawn_usd)} withdrawn + ${fmtUsd(p.total_fees_realized_usd)} fees` : undefined} />
          {isOpen ? (
            <Stat label="Current Value" value={fmtUsd(p.current_position_value_usd)} sub={p.current_unclaimed_fees_usd != null && p.current_unclaimed_fees_usd > 0 ? `+${fmtUsd(p.current_unclaimed_fees_usd)} unclaimed` : undefined} />
          ) : (
            <Stat label="Fee Income" value={fmtUsd(p.total_fees_realized_usd)} />
          )}
          <Stat label="Fee PnL" value={fmtUsd(p.fee_pnl_usd)} positive={p.fee_pnl_usd != null ? p.fee_pnl_usd >= 0 : undefined} />
          {isCL ? (
            <Stat label="IL" value={fmtUsd(p.impermanent_loss_usd)} sub={p.impermanent_loss_pct != null ? fmtPct(p.impermanent_loss_pct) : undefined} positive={p.impermanent_loss_usd != null ? p.impermanent_loss_usd >= 0 : undefined} />
          ) : (
            <Stat label="HODL Benchmark" value={fmtUsd(p.hodl_benchmark_value_usd)} />
          )}
        </div>
      </Card>

      {/* Range info (CL only) */}
      {isCL && isOpen && (
        <Card>
          <CardHeader title="Price Range" />
          <div className="grid grid-cols-2 gap-6 px-5 py-4 sm:grid-cols-4">
            <div>
              <p className="text-xs font-medium text-gray-400">Current price</p>
              <p className="mt-1 text-sm font-semibold text-gray-800">{p.pool_price_token0_in_token1 != null ? p.pool_price_token0_in_token1.toFixed(6) : "—"} {p.token1_symbol ?? ""}/{p.token0_symbol ?? ""}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-400">Range low</p>
              <p className="mt-1 text-sm font-semibold text-gray-800">{fmtUsd(p.price_lower_token0_usd)}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-400">Range high</p>
              <p className="mt-1 text-sm font-semibold text-gray-800">{fmtUsd(p.price_upper_token0_usd)}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-400">Holdings</p>
              <p className="mt-1 text-sm font-semibold text-gray-800">
                {p.token0_amount != null ? p.token0_amount.toFixed(4) : "—"} {p.token0_symbol ?? ""}
                {" / "}
                {p.token1_amount != null ? p.token1_amount.toFixed(4) : "—"} {p.token1_symbol ?? ""}
              </p>
            </div>
          </div>
        </Card>
      )}

      {/* Value history chart */}
      <Card>
        <CardHeader title="Position History" />
        <PositionChart points={positionHistory.points} />
      </Card>

      {/* Events */}
      <Card>
        <CardHeader title={`Events (${events.length})`} />
        {events.length === 0 ? (
          <p className="px-5 py-5 text-sm text-gray-400">No events recorded.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#f0f2f5]">
                  {["Time", "Type", "Value", "Token 0 Δ", "Token 1 Δ", "Tx"].map((h) => (
                    <th key={h} className={`py-2.5 text-xs font-semibold uppercase tracking-wide text-gray-400 ${h === "Time" ? "pl-5 pr-3 text-left" : h === "Tx" ? "pr-5 text-right" : "pr-3 text-right"}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f8f9fb]">
                {events.map((e, i) => {
                  const typeColor = e.event_type === "deposit" ? "text-emerald-600" : e.event_type === "withdraw" ? "text-red-500" : e.event_type === "collect" ? "text-amber-600" : "text-gray-600";
                  return (
                    <tr key={i} className="hover:bg-[#f8f9fb]">
                      <td className="py-3 pl-5 pr-3 text-gray-500">{fmtDate(e.block_timestamp)}</td>
                      <td className={`py-3 pr-3 font-medium capitalize ${typeColor}`}>{e.event_type}</td>
                      <td className="py-3 pr-3 text-right tabular-nums text-gray-800">{fmtUsd(e.gross_value_usd)}</td>
                      <td className="py-3 pr-3 text-right tabular-nums text-gray-600">{e.token0_delta != null ? e.token0_delta.toFixed(4) : "—"}</td>
                      <td className="py-3 pr-3 text-right tabular-nums text-gray-600">{e.token1_delta != null ? e.token1_delta.toFixed(4) : "—"}</td>
                      <td className="py-3 pr-5 text-right font-mono text-xs text-gray-400">
                        <a href={txUrl(p.chain_id ?? 8453, e.tx_hash)} target="_blank" rel="noopener noreferrer" className="hover:text-blue-600 hover:underline">
                          {shortAddr(e.tx_hash)}
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export default function PoolPage() {
  return (
    <Suspense fallback={<div className="flex h-64 items-center justify-center"><div className="h-7 w-7 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" /></div>}>
      <PoolDetailContent />
    </Suspense>
  );
}
