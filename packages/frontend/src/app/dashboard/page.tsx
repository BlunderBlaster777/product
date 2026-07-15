"use client";
import { useState, useMemo, useEffect } from "react";
import dynamic from "next/dynamic";
import type { ApexChartProps } from "react-apexcharts";
import type { ComponentType } from "react";
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { ChainLogo } from "@/components/chain-logo";
import type {
  DashboardResponse,
  TokenPnlResponse,
  PortfolioHistoryResponse,
  LiquidityPnlResponse,
} from "@/lib/types";

const ApexChart = dynamic<ApexChartProps>(
  () => import("react-apexcharts").then((m) => m.default as ComponentType<ApexChartProps>),
  { ssr: false },
);

const REFRESH_MS = 60_000;

// ── Formatters ──────────────────────────────────────────────────────────────

function fmtUsd(v: number | null | undefined, compact = false): string {
  if (v == null) return "—";
  if (compact) {
    if (Math.abs(v) >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
    if (Math.abs(v) >= 1_000) return `$${(v / 1_000).toFixed(2)}k`;
  }
  return v.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtPct(v: number | null | undefined): string {
  if (v == null) return "—";
  return `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
}

function shortAddr(addr: string): string {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

// ── Chart helpers ────────────────────────────────────────────────────────────

const AXIS_COLOR = "#9ca3af";
const GRID_COLOR = "#f3f4f6";

function areaChartOptions(color: string, categories: string[], yFormatter: (v: number) => string): ApexCharts.ApexOptions {
  return {
    chart: { type: "area", background: "transparent", toolbar: { show: false }, zoom: { enabled: false }, animations: { enabled: false }, sparkline: { enabled: false }, width: "100%" },
    colors: [color],
    stroke: { curve: "smooth", width: 2 },
    fill: {
      type: "gradient",
      gradient: {
        shadeIntensity: 0,
        colorStops: [
          { offset: 0, color, opacity: 0.22 },
          { offset: 80, color, opacity: 0.04 },
          { offset: 100, color, opacity: 0 },
        ],
      },
    },
    dataLabels: { enabled: false },
    markers: { size: 0 },
    xaxis: {
      categories,
      labels: { style: { colors: AXIS_COLOR, fontSize: "11px" }, rotate: 0, formatter: (v: string) => v.slice(5) },
      axisBorder: { show: false },
      axisTicks: { show: false },
      tickAmount: 3,
    },
    yaxis: { labels: { style: { colors: AXIS_COLOR, fontSize: "11px" }, formatter: yFormatter }, opposite: false },
    grid: { borderColor: GRID_COLOR, strokeDashArray: 0, padding: { left: 0, right: 8 } },
    tooltip: {
      theme: "light",
      style: { fontSize: "12px" },
      y: { formatter: yFormatter },
    },
    legend: { show: false },
  };
}

function yUsd(v: number): string {
  if (Math.abs(v) >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (Math.abs(v) >= 1_000) return `$${(v / 1_000).toFixed(2)}k`;
  return `$${v.toFixed(2)}`;
}

function yPct(v: number): string { return `${v.toFixed(2)}%`; }

// ── Card shell ───────────────────────────────────────────────────────────────

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl border border-[#e8eaf0] bg-white shadow-[0_1px_4px_rgba(0,0,0,0.06)] ${className}`}>
      {children}
    </div>
  );
}

function CardHeader({ title, actions }: { title: string; actions?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between px-5 pt-5 pb-1">
      <p className="text-sm font-semibold text-gray-700">{title}</p>
      {actions}
    </div>
  );
}

// ── Stat bar ─────────────────────────────────────────────────────────────────

function StatBar({
  totalValue,
  pnl24h,
  pnl24hPct,
  avgApy,
  healthScore,
}: {
  totalValue: number | null;
  pnl24h: number | null;
  pnl24hPct: number | null;
  avgApy: number | null;
  healthScore: number | null;
}) {
  const pnlPositive = (pnl24h ?? 0) >= 0;

  return (
    <Card className="mb-6">
      <div className="grid grid-cols-2 divide-x divide-[#f0f2f5] md:grid-cols-4">
        {/* Total value */}
        <div className="px-6 py-5">
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-400">Total Portfolio Value</p>
          <p className="text-[1.6rem] font-bold leading-tight text-gray-900 tabular-nums">
            {fmtUsd(totalValue)}
          </p>
          <div className="mt-1 h-0.5 w-16 rounded-full bg-blue-600 opacity-60" />
        </div>

        {/* 24h P/L */}
        <div className="px-6 py-5">
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-400">Overall P/L (24h)</p>
          <p className={`text-[1.6rem] font-bold leading-tight tabular-nums ${pnlPositive ? "text-emerald-500" : "text-red-500"}`}>
            {pnl24h != null ? `${pnlPositive ? "+" : ""}${fmtUsd(pnl24h)}` : "—"}
            {pnl24hPct != null && (
              <span className="ml-2 text-base font-semibold">
                ({fmtPct(pnl24hPct)})
              </span>
            )}
          </p>
        </div>

        {/* Weighted avg APY */}
        <div className="px-6 py-5">
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-400">Weighted Avg APY</p>
          <p className="text-[1.6rem] font-bold leading-tight text-gray-900 tabular-nums">
            {avgApy != null ? `${avgApy.toFixed(2)}%` : "—"}
          </p>
        </div>

        {/* Health score gauge */}
        <div className="px-6 py-5">
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-400">Portfolio Health Score</p>
          <div className="flex items-center gap-3">
            <p className="text-[1.6rem] font-bold leading-tight text-gray-900 tabular-nums">
              {healthScore != null ? `${healthScore.toFixed(2)} / 10` : "—"}
            </p>
            {healthScore != null && <GaugeMini value={healthScore} max={10} />}
          </div>
        </div>
      </div>
    </Card>
  );
}

function GaugeMini({ value, max }: { value: number; max: number }) {
  const pct = Math.min(value / max, 1);
  const r = 22;
  const circumference = Math.PI * r;
  const dash = circumference * pct;
  const color = pct >= 0.7 ? "#10b981" : pct >= 0.4 ? "#f59e0b" : "#ef4444";

  return (
    <svg width="52" height="30" viewBox="0 0 52 30">
      <path d="M4 28 A22 22 0 0 1 48 28" fill="none" stroke="#e5e7eb" strokeWidth="5" strokeLinecap="round" />
      <path
        d="M4 28 A22 22 0 0 1 48 28"
        fill="none"
        stroke={color}
        strokeWidth="5"
        strokeLinecap="round"
        strokeDasharray={`${dash} ${circumference}`}
      />
    </svg>
  );
}

// ── Time range selector ──────────────────────────────────────────────────────

type Range = "1W" | "1M" | "3M" | "1Y" | "All";
const RANGES: Range[] = ["1W", "1M", "3M", "1Y", "All"];

function rangeDays(r: Range): number | null {
  if (r === "1W") return 7;
  if (r === "1M") return 30;
  if (r === "3M") return 90;
  if (r === "1Y") return 365;
  return null;
}

// ── Main page ────────────────────────────────────────────────────────────────

export default function DashboardPage() {
  const { account } = useAuth();
  const [range, setRange] = useState<Range>("1W");
  const [historyRange, setHistoryRange] = useState<Range>("All");

  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [tokenPnl, setTokenPnl] = useState<TokenPnlResponse | null>(null);
  const [portfolioHistory, setPortfolioHistory] = useState<PortfolioHistoryResponse | null>(null);
  const [lpPnl, setLpPnl] = useState<LiquidityPnlResponse | null>(null);

  const accountId = account?.id ?? null;

  useEffect(() => {
    if (!accountId) return;
    const fetch = () => {
      api.get<DashboardResponse>(`/api/accounts/${accountId}/dashboard`, true).then(setDashboard).catch(() => {});
      api.get<TokenPnlResponse>(`/api/accounts/${accountId}/pnl/tokens`, true).then(setTokenPnl).catch(() => {});
      api.get<PortfolioHistoryResponse>(`/api/accounts/${accountId}/portfolio/history`, true).then(setPortfolioHistory).catch(() => {});
      api.get<LiquidityPnlResponse>(`/api/accounts/${accountId}/pnl/liquidity`, true).then(setLpPnl).catch(() => {});
    };
    fetch();
    const id = setInterval(fetch, REFRESH_MS);
    return () => clearInterval(id);
  }, [accountId]);

  // Derived totals
  const tokenValue = tokenPnl?.summary?.market_value_usd ?? 0;
  const lpValue = lpPnl?.summary?.current_value_usd ?? 0;
  const totalValue = tokenValue + lpValue;

  const tokenPnl24h = tokenPnl?.summary?.unrealized_pnl_usd ?? null;
  const pnl24hPct = totalValue > 0 && tokenPnl24h != null ? (tokenPnl24h / (totalValue - tokenPnl24h)) * 100 : null;

  // Filter portfolio history by range
  const historyPoints = useMemo(() => {
    if (!portfolioHistory?.points) return [];
    const days = rangeDays(range);
    const nonZero = portfolioHistory.points.filter((p) => p.total_value_usd > 0);
    if (!days) return nonZero;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    const cutoffStr = cutoff.toISOString().slice(0, 10);
    return nonZero.filter((p) => p.snapshot_date >= cutoffStr);
  }, [portfolioHistory, range]);

  const historyDates = historyPoints.map((p) => p.snapshot_date);
  const historyValues = historyPoints.map((p) => p.total_value_usd);

  // Full history chart — separate range selector
  const historyChartPoints = useMemo(() => {
    if (!portfolioHistory?.points) return [];
    const nonZero = portfolioHistory.points.filter((p) => p.total_value_usd > 0);
    const days = rangeDays(historyRange);
    if (!days) return nonZero;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    const cutoffStr = cutoff.toISOString().slice(0, 10);
    return nonZero.filter((p) => p.snapshot_date >= cutoffStr);
  }, [portfolioHistory, historyRange]);

  // Daily P/L = day-over-day diff
  const dailyPnl = historyValues.map((v, i) => (i === 0 ? 0 : v - historyValues[i - 1]));

  // Daily performance % = day-over-day return
  const dailyPerf = historyValues.map((v, i) => {
    if (i === 0 || historyValues[i - 1] === 0) return 0;
    return ((v - historyValues[i - 1]) / historyValues[i - 1]) * 100;
  });

  // Top tokens for asset performance table
  const topTokens = useMemo(() => {
    if (!tokenPnl?.rows) return [];
    return [...tokenPnl.rows]
      .filter((r) => r.market_value_usd != null && r.market_value_usd > 0)
      .sort((a, b) => (b.market_value_usd ?? 0) - (a.market_value_usd ?? 0))
      .slice(0, 5);
  }, [tokenPnl]);

  // Allocation breakdown
  const allocationData = useMemo(() => {
    if (!tokenPnl?.rows) return [];
    const total = tokenValue + lpValue;
    if (total === 0) return [];
    const bySymbol: Record<string, number> = {};
    for (const r of tokenPnl.rows) {
      const sym = (r.canonical_symbol ?? r.token_symbol ?? "Other").toUpperCase();
      bySymbol[sym] = (bySymbol[sym] ?? 0) + (r.market_value_usd ?? 0);
    }
    if (lpValue > 0) bySymbol["LP Positions"] = (bySymbol["LP Positions"] ?? 0) + lpValue;
    return Object.entries(bySymbol)
      .map(([name, value]) => ({ name, value, pct: (value / total) * 100 }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [tokenPnl, tokenValue, lpValue]);

  // Health score: ratio of healthy positions (no over-leveraged lending)
  const healthScore = useMemo(() => {
    if (!dashboard) return null;
    const positions = dashboard.latest_protocol_positions;
    if (positions.length === 0) return null;
    const healthy = positions.filter((p) => (p.health_factor ?? 99) > 1.5).length;
    return (healthy / positions.length) * 10;
  }, [dashboard]);

  const PIE_COLORS = ["#2e4db2", "#c9a84c", "#374151", "#6b7280", "#10b981", "#3b82f6"];

  return (
    <div>
      {/* Page header */}
      <div className="mb-5 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">My Portfolio Overview</h1>
        <RangeSelector range={range} onChange={setRange} />
      </div>

      {/* System alert */}
      {dashboard?.system_alert && (
        <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {dashboard.system_alert}
        </div>
      )}

      {/* KPI stat bar */}
      <StatBar
        totalValue={totalValue || null}
        pnl24h={tokenPnl24h}
        pnl24hPct={pnl24hPct}
        avgApy={null}
        healthScore={healthScore}
      />

      {/* 3 area charts */}
      <div className="mb-6 grid gap-5 lg:grid-cols-3">
        <Card>
          <CardHeader title="Daily Portfolio Value (USD)" />
          <div className="pb-2">
            {historyPoints.length >= 2
              ? <PortfolioAreaChart data={historyPoints.map((p, i) => ({ date: p.snapshot_date.slice(5), value: historyValues[i] }))} dataKey="value" color="#2563eb" formatter={yUsd} />
              : <EmptyChart />}
          </div>
        </Card>

        <Card>
          <CardHeader title="Daily Net P/L (USD)" />
          <div className="pb-2">
            {historyPoints.length >= 2
              ? <PortfolioAreaChart data={historyPoints.map((p, i) => ({ date: p.snapshot_date.slice(5), value: dailyPnl[i] }))} dataKey="value" color="#10b981" formatter={yUsd} centerAtZero />
              : <EmptyChart />}
          </div>
        </Card>

        <Card>
          <CardHeader title="Daily Portfolio Performance (%)" />
          <div className="pb-2">
            {historyPoints.length >= 2
              ? <PortfolioAreaChart data={historyPoints.map((p, i) => ({ date: p.snapshot_date.slice(5), value: dailyPerf[i] }))} dataKey="value" color="#c9a84c" formatter={yPct} centerAtZero />
              : <EmptyChart />}
          </div>
        </Card>
      </div>

      {/* Bottom row: allocation pie + asset performance table */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Allocation pie */}
        <Card>
          <CardHeader title="Portfolio Allocation by Asset Class" />
          <div className="flex flex-col items-center gap-4 px-5 py-4 sm:flex-row sm:items-start">
            {allocationData.length >= 2 ? (
              <>
                <div className="shrink-0">
                  <ApexChart
                    type="donut"
                    width={200}
                    height={200}
                    series={allocationData.map((d) => d.value)}
                    options={{
                      chart: { background: "transparent", animations: { enabled: false } },
                      colors: PIE_COLORS,
                      labels: allocationData.map((d) => d.name),
                      dataLabels: { enabled: false },
                      legend: { show: false },
                      stroke: { width: 2, colors: ["#ffffff"] },
                      plotOptions: {
                        pie: {
                          donut: {
                            size: "68%",
                            labels: {
                              show: true,
                              name: { show: false },
                              value: { show: false },
                              total: {
                                show: true,
                                showAlways: true,
                                label: fmtUsd(totalValue, true),
                                color: "#111827",
                                fontSize: "16px",
                                fontWeight: "700",
                                formatter: () => "",
                              },
                            },
                          },
                        },
                      },
                      tooltip: { y: { formatter: (v: number) => `$${Number(v).toFixed(2)}` } },
                    }}
                  />
                </div>
                <ul className="flex flex-col gap-2 text-sm">
                  {allocationData.map((d, i) => (
                    <li key={d.name} className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-sm shrink-0" style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }} />
                      <span className="text-gray-600">{d.name}</span>
                      <span className="ml-auto pl-4 tabular-nums text-gray-400">{d.pct.toFixed(2)}%</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="py-8 text-center text-sm text-gray-400 w-full">No allocation data yet — sync a wallet to populate.</p>
            )}
          </div>
        </Card>

        {/* Asset performance table */}
        <Card>
          <CardHeader title="Asset Performance Table (Top 5)" />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#f0f2f5]">
                  <th className="py-2.5 pl-5 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Token</th>
                  <th className="py-2.5 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Chain</th>
                  <th className="py-2.5 pr-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-400">Value (USD)</th>
                  <th className="py-2.5 pr-5 text-right text-xs font-semibold uppercase tracking-wide text-gray-400">24h P/L (%)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f8f9fb]">
                {topTokens.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-sm text-gray-400">No token holdings yet.</td>
                  </tr>
                )}
                {topTokens.map((r) => {
                  const unrealizedPct =
                    r.unrealized_pnl_usd != null && r.cost_basis_total_usd && r.cost_basis_total_usd > 0
                      ? (r.unrealized_pnl_usd / r.cost_basis_total_usd) * 100
                      : null;
                  const pos = (unrealizedPct ?? 0) >= 0;
                  const sym = (r.canonical_symbol ?? r.token_symbol ?? "?").toUpperCase();
                  return (
                    <tr
                      key={`${r.wallet_address}-${r.token_address}`}
                      className="cursor-pointer transition-colors hover:bg-[#f8f9fb]"
                      onClick={() => (window.location.href = `/dashboard/token?wallet=${r.wallet_address}&token=${r.token_address}`)}
                    >
                      <td className="py-3 pl-5 pr-3">
                        <div className="flex items-center gap-2.5">
                          <TokenIcon symbol={sym} logoUrl={r.logo_url} />
                          <span className="font-semibold text-gray-800">{sym}</span>
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-1.5">
                          <ChainLogo chainId={8453} />
                          <span className="text-gray-500">Base</span>
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-right tabular-nums font-medium text-gray-800">
                        {fmtUsd(r.market_value_usd, true)}
                      </td>
                      <td className={`py-3 pr-5 text-right tabular-nums font-semibold ${pos ? "text-emerald-500" : "text-red-500"}`}>
                        {unrealizedPct != null ? fmtPct(unrealizedPct) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      {/* LP Positions */}
      {lpPnl && lpPnl.rows.length > 0 && (
        <div className="mt-5">
          <Card>
            <CardHeader title="Liquidity Positions" />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#f0f2f5]">
                    <th className="py-2.5 pl-5 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Pair</th>
                    <th className="py-2.5 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Protocol</th>
                    <th className="py-2.5 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Status</th>
                    <th className="py-2.5 pr-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-400">Value</th>
                    <th className="py-2.5 pr-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-400">Total PnL</th>
                    <th className="py-2.5 pr-5 text-right text-xs font-semibold uppercase tracking-wide text-gray-400">Fees PnL</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f8f9fb]">
                  {lpPnl.rows.map((r) => {
                    const pair = `${(r.token0_symbol ?? "?").toUpperCase()}/${(r.token1_symbol ?? "?").toUpperCase()}`;
                    const pnlPos = (r.total_pnl_usd ?? 0) >= 0;
                    const feePos = (r.fee_pnl_usd ?? 0) >= 0;
                    const inRange = r.is_in_range;
                    return (
                      <tr
                        key={r.position_id}
                        className="cursor-pointer transition-colors hover:bg-[#f8f9fb]"
                        onClick={() => (window.location.href = `/dashboard/pool?position=${r.position_id}`)}
                      >
                        <td className="py-3 pl-5 pr-3 font-semibold text-gray-800">{pair}</td>
                        <td className="py-3 pr-3 capitalize text-gray-500">{r.protocol}</td>
                        <td className="py-3 pr-3">
                          {r.status !== "open"
                            ? <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-500">Closed</span>
                            : inRange === true
                              ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">In range</span>
                              : inRange === false
                                ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-700">Out of range</span>
                                : <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-700">Open</span>}
                        </td>
                        <td className="py-3 pr-3 text-right tabular-nums text-gray-800">{fmtUsd(r.current_position_value_usd)}</td>
                        <td className={`py-3 pr-3 text-right tabular-nums font-semibold ${pnlPos ? "text-emerald-500" : "text-red-500"}`}>{fmtUsd(r.total_pnl_usd)}</td>
                        <td className={`py-3 pr-5 text-right tabular-nums font-semibold ${feePos ? "text-emerald-500" : "text-red-500"}`}>{fmtUsd(r.fee_pnl_usd)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Portfolio history */}
      <div className="mt-5">
        <Card>
          <CardHeader
            title="Portfolio Value History"
            actions={<RangeSelector range={historyRange} onChange={setHistoryRange} />}
          />
          <div className="pb-4 pt-1">
            {historyChartPoints.length >= 2
              ? <HistoryAreaChart data={historyChartPoints} />
              : <div className="flex h-[280px] items-center justify-center text-sm text-gray-300">No data yet</div>}
          </div>
        </Card>
      </div>

      {/* Empty state if no wallets */}
      {dashboard && dashboard.wallets.length === 0 && tokenPnl?.rows?.length === 0 && (
        <div className="mt-6 rounded-2xl border border-dashed border-gray-200 bg-white py-14 text-center">
          <p className="text-base font-semibold text-gray-700">No wallets connected yet</p>
          <p className="mt-1 text-sm text-gray-400">Go to Account to add your first wallet and run a sync.</p>
          <a href="/dashboard/account" className="mt-4 inline-block rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700">
            Add wallet →
          </a>
        </div>
      )}
    </div>
  );
}

// ── History chart (smart ticks, data-fitting domain) ─────────────────────────

function HistoryAreaChart({ data }: { data: { snapshot_date: string; total_value_usd: number }[] }) {
  const vals = data.map((d) => d.total_value_usd);
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  const pad = (maxVal - minVal) * 0.12 || maxVal * 0.05 || 1;
  const domainMin = Math.max(0, minVal - pad);
  const domainMax = maxVal + pad;

  // Pick ~5 evenly-spaced tick indices so labels never overlap
  const tickIndices = (() => {
    const n = data.length;
    if (n <= 6) return data.map((_, i) => i);
    const step = Math.floor(n / 5);
    const indices = [];
    for (let i = 0; i < n - 1; i += step) indices.push(i);
    indices.push(n - 1);
    return [...new Set(indices)];
  })();
  const tickDates = new Set(tickIndices.map((i) => data[i].snapshot_date));

  const fmt = (date: string) => {
    const [, mm, dd] = date.split("-");
    const monthNames = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    return `${monthNames[parseInt(mm, 10) - 1]} ${parseInt(dd, 10)}`;
  };

  return (
    <ResponsiveContainer width="100%" height={280}>
      <AreaChart
        data={data}
        margin={{ top: 12, right: 24, left: 0, bottom: 0 }}
      >
        <defs>
          <linearGradient id="hist-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2563eb" stopOpacity={0.18} />
            <stop offset="70%" stopColor="#2563eb" stopOpacity={0.04} />
            <stop offset="100%" stopColor="#2563eb" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="#f0f2f5" strokeDasharray="4 4" vertical={false} />
        <XAxis
          dataKey="snapshot_date"
          tick={{ fontSize: 11, fill: "#9ca3af" }}
          axisLine={false}
          tickLine={false}
          tickFormatter={(v: string) => tickDates.has(v) ? fmt(v) : ""}
          interval={0}
        />
        <YAxis
          domain={[domainMin, domainMax]}
          tick={{ fontSize: 11, fill: "#9ca3af" }}
          axisLine={false}
          tickLine={false}
          width={60}
          tickFormatter={yUsd}
          tickCount={5}
        />
        <Tooltip
          contentStyle={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 10, fontSize: 12, boxShadow: "0 4px 12px rgba(0,0,0,0.08)" }}
          formatter={(v: unknown) => [fmtUsd(v as number), "Portfolio Value"] as [string, string]}
          labelFormatter={(label: unknown) => fmt(String(label))}
          labelStyle={{ color: "#374151", fontWeight: 600, marginBottom: 2 }}
        />
        <Area
          type="monotone"
          dataKey="total_value_usd"
          stroke="#2563eb"
          strokeWidth={2}
          fill="url(#hist-grad)"
          dot={false}
          activeDot={{ r: 5, fill: "#2563eb", strokeWidth: 2, stroke: "#fff" }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

// ── Recharts area chart ───────────────────────────────────────────────────────

function PortfolioAreaChart({ data, dataKey, color, formatter, centerAtZero = false, height = 180 }: {
  data: Record<string, string | number>[];
  dataKey: string;
  color: string;
  formatter: (v: number) => string;
  centerAtZero?: boolean;
  height?: number;
}) {
  const gradId = `grad-${color.replace("#", "")}-${height}`;

  const domain: [number | string, number | string] = centerAtZero
    ? (() => {
        const vals = data.map((d) => d[dataKey] as number).filter((v) => Number.isFinite(v));
        const abs = Math.max(...vals.map(Math.abs), 0.01);
        const padded = abs * 1.2;
        return [-padded, padded];
      })()
    : ["auto", "auto"];

  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.22} />
            <stop offset="85%" stopColor={color} stopOpacity={0.04} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="0" stroke="#f3f4f6" vertical={false} />
        <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#9ca3af" }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
        <YAxis domain={domain} tick={{ fontSize: 11, fill: "#9ca3af" }} axisLine={false} tickLine={false} width={56} tickFormatter={formatter} />
        <Tooltip
          contentStyle={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 8, fontSize: 12 }}
          formatter={(v: unknown) => [formatter(v as number), ""] as [string, string]}
          labelStyle={{ color: "#6b7280" }}
        />
        <Area type="monotone" dataKey={dataKey} stroke={color} strokeWidth={2} fill={`url(#${gradId})`} dot={false} activeDot={{ r: 4, fill: color }} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

// ── Small helpers ────────────────────────────────────────────────────────────

function RangeSelector({ range, onChange }: { range: Range; onChange: (r: Range) => void }) {
  return (
    <div className="flex items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-1 py-1 text-sm shadow-sm">
      {RANGES.map((r) => (
        <button
          key={r}
          type="button"
          onClick={() => onChange(r)}
          className={`rounded-md px-3 py-1 font-medium transition-colors ${
            range === r ? "bg-gray-900 text-white" : "text-gray-500 hover:bg-gray-50 hover:text-gray-700"
          }`}
        >
          {r}
        </button>
      ))}
    </div>
  );
}

function EmptyChart() {
  return <div className="flex h-[180px] items-center justify-center text-sm text-gray-300">No data yet</div>;
}


function TokenIcon({ symbol, logoUrl }: { symbol: string; logoUrl?: string | null }) {
  if (logoUrl) {
    return <img src={logoUrl} alt={symbol} className="h-6 w-6 rounded-full object-cover" />;
  }
  const color = stringToColor(symbol);
  return (
    <span
      className="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold text-white"
      style={{ backgroundColor: color }}
    >
      {symbol.slice(0, 2).toUpperCase()}
    </span>
  );
}

function stringToColor(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = s.charCodeAt(i) + ((h << 5) - h);
  return `hsl(${h % 360}, 55%, 45%)`;
}
