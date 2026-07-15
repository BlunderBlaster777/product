"use client";

import { useState, useEffect, useMemo, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, ReferenceLine } from "recharts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { txUrl } from "@/lib/chains";
import type { TokenPnlHistoryResponse, TokenLotsResponse, TokenPnlResponse } from "@/lib/types";

// ── Formatters ────────────────────────────────────────────────────────────────

function fmtUsd(v: number | null | undefined): string {
  if (v == null) return "—";
  return v.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtQty(v: number | null | undefined, decimals = 4): string {
  if (v == null) return "—";
  return v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: decimals });
}

function fmtPct(v: number | null | undefined): string {
  if (v == null) return "—";
  return `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
}

function fmtDate(dateStr: string): string {
  const [, mm, dd] = dateStr.split("-");
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `${months[parseInt(mm,10)-1]} ${parseInt(dd,10)}`;
}

function fmtTs(ts: number): string {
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

// ── PnL chart ─────────────────────────────────────────────────────────────────

type ChartMode = "value" | "pnl" | "price";

function TokenChart({ points, mode }: {
  points: TokenPnlHistoryResponse["points"];
  mode: ChartMode;
}) {
  const data = useMemo(() => points.map((p) => ({
    date: p.date,
    value: mode === "value" ? p.market_value_usd : mode === "pnl" ? p.total_pnl_usd : p.price_usd,
  })), [points, mode]);

  const color = mode === "pnl" ? "#10b981" : mode === "price" ? "#c9a84c" : "#2563eb";
  const gradId = `tok-grad-${mode}`;

  const vals = data.map((d) => d.value).filter((v): v is number => v != null);
  const showZeroLine = mode === "pnl" && vals.some((v) => v < 0) && vals.some((v) => v > 0);

  const domain: [number | string, number | string] = mode === "pnl"
    ? (() => {
        const abs = Math.max(...vals.map(Math.abs), 0.01);
        return [-abs * 1.15, abs * 1.15];
      })()
    : ["auto", "auto"];

  // Smart tick labels
  const tickDates = useMemo(() => {
    const n = data.length;
    if (n <= 6) return new Set(data.map((d) => d.date));
    const step = Math.floor(n / 5);
    const indices: number[] = [];
    for (let i = 0; i < n - 1; i += step) indices.push(i);
    indices.push(n - 1);
    return new Set([...new Set(indices)].map((i) => data[i].date));
  }, [data]);

  const yFmt = (v: number) => {
    if (mode === "price") {
      if (Math.abs(v) >= 1000) return `$${(v/1000).toFixed(1)}k`;
      if (Math.abs(v) >= 1) return `$${v.toFixed(2)}`;
      return `$${v.toFixed(4)}`;
    }
    if (Math.abs(v) >= 1000) return `$${(v/1000).toFixed(1)}k`;
    return `$${v.toFixed(2)}`;
  };

  return (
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
        {showZeroLine && <ReferenceLine y={0} stroke="#d1d5db" strokeDasharray="3 3" />}
        <XAxis
          dataKey="date"
          tick={{ fontSize: 11, fill: "#9ca3af" }}
          axisLine={false}
          tickLine={false}
          tickFormatter={(v: string) => tickDates.has(v) ? fmtDate(v) : ""}
          interval={0}
        />
        <YAxis
          domain={domain}
          tick={{ fontSize: 11, fill: "#9ca3af" }}
          axisLine={false}
          tickLine={false}
          width={62}
          tickFormatter={yFmt}
          tickCount={5}
        />
        <Tooltip
          contentStyle={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 10, fontSize: 12, boxShadow: "0 4px 12px rgba(0,0,0,0.08)" }}
          formatter={(v: unknown) => [v != null ? yFmt(v as number) : "—", mode === "value" ? "Market value" : mode === "pnl" ? "Total PnL" : "Price"] as [string, string]}
          labelFormatter={(l: unknown) => fmtDate(String(l))}
          labelStyle={{ color: "#374151", fontWeight: 600, marginBottom: 2 }}
        />
        <Area type="monotone" dataKey="value" stroke={color} strokeWidth={2} fill={`url(#${gradId})`} dot={false} activeDot={{ r: 4, fill: color, strokeWidth: 2, stroke: "#fff" }} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

function TokenDetailContent() {
  const { account } = useAuth();
  const params = useSearchParams();
  const walletAddress = params.get("wallet") ?? "";
  const tokenAddress = params.get("token") ?? "";

  const [history, setHistory] = useState<TokenPnlHistoryResponse | null>(null);
  const [lots, setLots] = useState<TokenLotsResponse | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [chartMode, setChartMode] = useState<ChartMode>("value");

  useEffect(() => {
    if (!account?.id || !walletAddress || !tokenAddress) return;
    setLoading(true);
    Promise.all([
      api.get<TokenPnlHistoryResponse>(`/api/accounts/${account.id}/pnl/tokens/${walletAddress}/${tokenAddress}/history`, true),
      api.get<TokenLotsResponse>(`/api/accounts/${account.id}/pnl/tokens/${walletAddress}/${tokenAddress}/lots`, true),
      api.get<TokenPnlResponse>(`/api/accounts/${account.id}/pnl/tokens`, true),
    ]).then(([h, l, pnl]) => {
      setHistory(h);
      setLots(l);
      const match = pnl.rows.find((r) => r.token_address.toLowerCase() === tokenAddress.toLowerCase() && r.wallet_address.toLowerCase() === walletAddress.toLowerCase());
      setLogoUrl(match?.logo_url ?? null);
    }).catch(() => {}).finally(() => setLoading(false));
  }, [account?.id, walletAddress, tokenAddress]);

  if (!account) return null;

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
      </div>
    );
  }

  if (!history?.available) {
    return (
      <div className="py-16 text-center">
        <p className="text-base font-semibold text-gray-700">No data for this token</p>
        <p className="mt-1 text-sm text-gray-400">Try syncing your wallet from the Account page.</p>
        <button onClick={() => window.history.back()} className="mt-4 rounded-lg border border-[#e2e8f0] px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50">
          ← Back
        </button>
      </div>
    );
  }

  const sym = (history.token_symbol ?? tokenAddress.slice(0, 6)).toUpperCase();
  const latest = history.points[history.points.length - 1];
  const prev = history.points[history.points.length - 2];

  const currentPrice = latest?.price_usd ?? null;
  const currentValue = latest?.market_value_usd ?? null;
  const currentQty = latest?.quantity ?? null;
  const totalPnl = latest?.total_pnl_usd ?? null;
  const unrealizedPnl = latest?.unrealized_pnl_usd ?? null;
  const realizedPnl = latest?.realized_pnl_usd ?? null;
  const costBasis = latest?.cost_basis_usd ?? null;

  const priceChange = currentPrice != null && prev?.price_usd != null && prev.price_usd !== 0
    ? ((currentPrice - prev.price_usd) / prev.price_usd) * 100
    : null;

  const totalPnlPct = costBasis != null && costBasis > 0 && totalPnl != null
    ? (totalPnl / costBasis) * 100
    : null;

  // Only show points that have a value for the selected chart mode
  const chartPoints = history.points.filter((p) =>
    chartMode === "value" ? p.market_value_usd != null :
    chartMode === "pnl" ? p.total_pnl_usd != null :
    p.price_usd != null
  );

  return (
    <div className="space-y-5">
      {/* Back + title */}
      <div className="flex items-center gap-3">
        <button onClick={() => window.history.back()} className="rounded-lg border border-[#e2e8f0] px-3 py-1.5 text-sm font-medium text-gray-500 hover:bg-gray-50">
          ← Back
        </button>
        <div className="flex items-center gap-3">
          {logoUrl
            ? <img src={logoUrl} alt={sym} className="h-10 w-10 rounded-full object-cover ring-1 ring-black/5" />
            : <span className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-600 text-sm font-bold text-white">{sym.slice(0, 2)}</span>
          }
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{sym}</h1>
            <p className="mt-0.5 font-mono text-xs text-gray-400">{shortAddr(tokenAddress)} · {shortAddr(walletAddress)}</p>
          </div>
        </div>
      </div>

      {/* Stat bar */}
      <Card>
        <div className="grid grid-cols-2 divide-x divide-[#f0f2f5] sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Current Price" value={currentPrice != null ? (currentPrice >= 1 ? fmtUsd(currentPrice) : `$${currentPrice.toFixed(6)}`) : "—"} sub={priceChange != null ? fmtPct(priceChange) + " (1d)" : undefined} positive={priceChange != null ? priceChange >= 0 : undefined} />
          <Stat label="Holdings" value={currentQty != null ? fmtQty(currentQty) : "—"} sub={sym} />
          <Stat label="Market Value" value={fmtUsd(currentValue)} />
          <Stat label="Cost Basis" value={fmtUsd(costBasis)} />
          <Stat label="Total PnL" value={fmtUsd(totalPnl)} sub={totalPnlPct != null ? fmtPct(totalPnlPct) : undefined} positive={totalPnl != null ? totalPnl >= 0 : undefined} />
          <Stat label="Unrealized / Realized" value={`${fmtUsd(unrealizedPnl)} / ${fmtUsd(realizedPnl)}`} />
        </div>
      </Card>

      {/* Chart */}
      <Card>
        <CardHeader
          title="Performance"
          actions={
            <div className="flex gap-1">
              {(["value", "pnl", "price"] as ChartMode[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setChartMode(m)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${chartMode === m ? "bg-gray-900 text-white" : "text-gray-500 hover:bg-gray-50"}`}
                >
                  {m === "value" ? "Value" : m === "pnl" ? "PnL" : "Price"}
                </button>
              ))}
            </div>
          }
        />
        <div className="pb-3 pt-1">
          {chartPoints.length >= 2
            ? <TokenChart points={chartPoints} mode={chartMode} />
            : <div className="flex h-[220px] items-center justify-center text-sm text-gray-300">Not enough data</div>}
        </div>
      </Card>

      {/* Acquisition lots */}
      <Card>
        <CardHeader title={`Acquisition Lots (${lots?.rows?.length ?? 0})`} />
        {!lots?.available || lots.rows.length === 0 ? (
          <p className="px-5 py-5 text-sm text-gray-400">No lot data available.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#f0f2f5]">
                  {["Acquired", "Amount", "Remaining", "Cost/Unit", "Total Cost", "Tx"].map((h) => (
                    <th key={h} className={`py-2.5 text-xs font-semibold uppercase tracking-wide text-gray-400 ${h === "Tx" ? "pr-5 text-right" : h === "Acquired" ? "pl-5 pr-3 text-left" : "pr-3 text-right"}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f8f9fb]">
                {lots.rows.map((lot, i) => (
                  <tr key={i} className="hover:bg-[#f8f9fb]">
                    <td className="py-3 pl-5 pr-3 text-gray-600">{fmtTs(lot.acquired_at)}</td>
                    <td className="py-3 pr-3 text-right tabular-nums text-gray-800">{fmtQty(lot.amount_acquired)}</td>
                    <td className={`py-3 pr-3 text-right tabular-nums font-medium ${lot.amount_remaining > 0 ? "text-emerald-600" : "text-gray-400"}`}>{fmtQty(lot.amount_remaining)}</td>
                    <td className="py-3 pr-3 text-right tabular-nums text-gray-700">{fmtUsd(lot.cost_basis_per_unit_usd)}</td>
                    <td className="py-3 pr-3 text-right tabular-nums text-gray-700">{fmtUsd(lot.cost_basis_total_usd)}</td>
                    <td className="py-3 pr-5 text-right font-mono text-xs text-gray-400">
                      <a
                        href={txUrl(8453, lot.acquisition_tx_hash)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:text-blue-600 hover:underline"
                      >
                        {shortAddr(lot.acquisition_tx_hash)}
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export default function TokenPage() {
  return (
    <Suspense fallback={<div className="flex h-64 items-center justify-center"><div className="h-7 w-7 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" /></div>}>
      <TokenDetailContent />
    </Suspense>
  );
}
