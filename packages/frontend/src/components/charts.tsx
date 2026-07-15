"use client";

import dynamic from "next/dynamic";
import type { ApexChartProps } from "react-apexcharts";
import type { ComponentType } from "react";
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  ReferenceLine,
  Legend,
} from "recharts";
import { TokenBadge } from "@/components/media-badges";
import type { TokenPnlRow, PortfolioSnapshotPoint } from "@/lib/types";

// Palette — APY Atlas dark mode inspired
const GOLD = "#c9a84c";
const GOLD_DIM = "rgba(201,168,76,0.15)";
const NAVY = "#1a2035";
const COLORS = ["#c9a84c", "#5b8ef0", "#34d399", "#f87171", "#a78bfa", "#38bdf8", "#fb923c", "#e879f9"];
const GRID_COLOR = "rgba(255,255,255,0.06)";
const AXIS_COLOR = "#8892a6";
const TOOLTIP_BG = "#141720";

export function fmtUsd(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
}

export function fmtUsdCompact(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 });
}

const AXIS_TICK = { fill: "#8892a6", fontSize: 11 };
const TOOLTIP_STYLE = {
  background: "rgba(20,23,32,0.96)",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: 10,
  fontSize: 12,
  boxShadow: "0 8px 32px rgba(0,0,0,0.6)",
  backdropFilter: "blur(16px)",
};
const TOOLTIP_ITEM_STYLE = { color: "#f0f2f5" };
const TOOLTIP_LABEL_STYLE = { color: "#8892a6" };
export const CARD_CLASS = "bg-panel border border-panel-border rounded-2xl backdrop-blur-xl p-5";

function usdFormatter(value: unknown): string {
  return fmtUsd(typeof value === "number" ? value : Number(value));
}

// ── ApexCharts dynamic wrapper (avoids window reference during SSR) ─────────
const ApexChart = dynamic<ApexChartProps>(
  () => import("react-apexcharts").then((m) => m.default as ComponentType<ApexChartProps>),
  { ssr: false },
);

function makeAreaOptions({
  categories,
  color,
  yFormatter,
  referenceLines,
}: {
  categories: string[];
  color: string;
  yFormatter?: (v: number) => string;
  referenceLines?: { value: number; label: string; color: string }[];
}): ApexCharts.ApexOptions {
  return {
    chart: {
      type: "area",
      background: "transparent",
      toolbar: { show: false },
      zoom: { enabled: false },
      animations: { enabled: false },
    },
    theme: { mode: "dark" },
    colors: [color],
    stroke: { curve: "smooth", width: 2 },
    fill: {
      type: "gradient",
      gradient: {
        shadeIntensity: 0,
        opacityFrom: 0.5,
        opacityTo: 0,
        stops: [0, 85, 100],
        colorStops: [
          { offset: 0, color, opacity: 0.5 },
          { offset: 85, color, opacity: 0.05 },
          { offset: 100, color, opacity: 0 },
        ],
      },
    },
    dataLabels: { enabled: false },
    markers: { size: 0 },
    xaxis: {
      categories,
      labels: { style: { colors: AXIS_COLOR, fontSize: "11px" } },
      axisBorder: { show: false },
      axisTicks: { show: false },
    },
    yaxis: {
      labels: {
        style: { colors: AXIS_COLOR, fontSize: "11px" },
        formatter: yFormatter ?? ((v: number) => String(v)),
      },
    },
    grid: { borderColor: GRID_COLOR, strokeDashArray: 0 },
    tooltip: {
      theme: "dark",
      style: { fontSize: "12px" },
      y: { formatter: yFormatter ?? ((v: number) => String(v)) },
      custom: undefined,
    },
    annotations: {
      yaxis: referenceLines?.map((r) => ({
        y: r.value,
        borderColor: r.color,
        strokeDashArray: 4,
        label: {
          text: r.label,
          style: { color: r.color, background: TOOLTIP_BG, fontSize: "11px" },
          position: "right",
        },
      })),
    },
    legend: { labels: { colors: AXIS_COLOR } },
  };
}

// ── Portfolio Value ─────────────────────────────────────────────────────────
export function PortfolioValueChart({ points, pctChange }: { points: PortfolioSnapshotPoint[]; pctChange: number | null }) {
  if (points.length === 0) {
    return (
      <section className={CARD_CLASS}>
        <h2 className="text-sm font-semibold text-ivory mb-1">Portfolio Value</h2>
        <p className="text-sm text-slate-warm">
          No history yet — this chart records one snapshot per day going forward, so it&apos;ll start filling in after the next sync.
        </p>
      </section>
    );
  }

  const latest = points[points.length - 1].total_value_usd;
  const pctLabel = pctChange == null ? null : `${pctChange >= 0 ? "+" : ""}${pctChange.toFixed(2)}%`;
  const pctTone = pctChange == null ? "text-slate-warm" : pctChange >= 0 ? "text-emerald-400" : "text-red-400";
  const lineColor = pctChange != null && pctChange < 0 ? "#f87171" : GOLD;

  const series = [{ name: "Value", data: points.map((p) => p.total_value_usd) }];
  const options = makeAreaOptions({
    categories: points.map((p) => p.snapshot_date),
    color: lineColor,
    yFormatter: (v) => fmtUsdCompact(v),
  });

  return (
    <section className={CARD_CLASS}>
      <div className="mb-4 flex items-baseline gap-3">
        <h2 className="text-sm font-semibold text-ivory">Portfolio Value</h2>
        {pctLabel && <span className={`text-sm font-medium tabular-nums ${pctTone}`}>{pctLabel}</span>}
        {!pctLabel && <span className="text-sm text-slate-warm">First day tracked</span>}
      </div>
      <p className="mb-3 text-2xl font-semibold tabular-nums text-ivory">{fmtUsd(latest)}</p>
      <ApexChart type="area" series={series} options={options} height={200} width="100%" />
    </section>
  );
}

// ── Allocation Donut ────────────────────────────────────────────────────────
export function AllocationChart({ rows }: { rows: TokenPnlRow[] }) {
  const data = rows
    .filter((r) => (r.market_value_usd ?? 0) > 0)
    .map((r) => ({
      name: (r.token_symbol ?? r.token_address).toUpperCase(),
      value: r.market_value_usd ?? 0,
      logo_url: r.logo_url,
      token_name: r.token_name,
      token_address: r.token_address,
    }))
    .sort((a, b) => b.value - a.value);

  if (data.length === 0) return null;

  const SINGLE_SLICE_COLOR = COLORS[0];

  if (data.length === 1) {
    const only = data[0];
    return (
      <section className={CARD_CLASS}>
        <h2 className="text-sm font-semibold text-ivory mb-4">Allocation by Token</h2>
        <div className="flex h-[240px] flex-col items-center justify-center gap-4 sm:flex-row sm:justify-between">
          <div className="relative flex h-44 w-44 items-center justify-center">
            <svg viewBox="0 0 160 160" className="h-44 w-44 overflow-visible" aria-label={`${only.name} allocation donut`}>
              <circle cx="80" cy="80" r="54" fill="none" stroke="rgba(156,163,175,0.12)" strokeWidth="20" />
              <circle cx="80" cy="80" r="54" fill="none" stroke={SINGLE_SLICE_COLOR} strokeWidth="20" strokeLinecap="round" />
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[11px] uppercase tracking-[0.18em] text-slate-warm">100%</span>
              <span className="mt-1 text-lg font-semibold text-ivory">{only.name}</span>
              <span className="mt-1 text-sm tabular-nums text-slate-light">{fmtUsd(only.value)}</span>
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-3 self-stretch sm:justify-center">
            <div className="flex items-center gap-3 text-sm text-ivory-muted">
              <TokenBadge src={only.logo_url} symbol={only.name} name={only.token_name} address={only.token_address} className="h-9 w-9" textClassName="text-[11px]" />
              <span className="font-medium text-ivory">{only.name}</span>
            </div>
            <p className="max-w-xs text-sm leading-6 text-slate-light">
              This wallet currently has one priced token position, so the allocation view is rendered as a full donut instead of a multi-slice pie.
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className={CARD_CLASS}>
      <h2 className="text-sm font-semibold text-ivory mb-4">Allocation by Token</h2>
      <ResponsiveContainer width="100%" height={240}>
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={58} outerRadius={90} paddingAngle={2} stroke="none" isAnimationActive={false}>
            {data.map((_, i) => (
              <Cell key={i} fill={COLORS[i % COLORS.length]} stroke="#0d1117" strokeWidth={2} />
            ))}
          </Pie>
          <Tooltip formatter={usdFormatter} contentStyle={TOOLTIP_STYLE} itemStyle={TOOLTIP_ITEM_STYLE} labelStyle={TOOLTIP_LABEL_STYLE} />
          <Legend wrapperStyle={{ fontSize: 12, color: "#9ca3af" }} iconType="circle" iconSize={8} />
        </PieChart>
      </ResponsiveContainer>
    </section>
  );
}

// ── PnL Bar Chart ───────────────────────────────────────────────────────────
export function TokenPnlChart({ rows }: { rows: TokenPnlRow[] }) {
  const data = rows
    .map((r) => ({
      name: (r.token_symbol ?? r.token_address).toUpperCase(),
      unrealized: r.unrealized_pnl_usd ?? 0,
      realized: r.realized_pnl_usd ?? 0,
    }))
    .sort((a, b) => a.unrealized + a.realized - (b.unrealized + b.realized));

  if (data.length === 0) return null;

  return (
    <section className={CARD_CLASS}>
      <h2 className="text-sm font-semibold text-ivory mb-4">PnL by Token</h2>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
          <XAxis dataKey="name" tick={AXIS_TICK} axisLine={{ stroke: "rgba(255,255,255,0.08)" }} tickLine={false} />
          <YAxis tick={AXIS_TICK} tickFormatter={(v: number) => fmtUsdCompact(v)} width={64} axisLine={false} tickLine={false} />
          <Tooltip formatter={usdFormatter} contentStyle={TOOLTIP_STYLE} itemStyle={TOOLTIP_ITEM_STYLE} labelStyle={TOOLTIP_LABEL_STYLE} cursor={{ fill: "rgba(255,255,255,0.04)" }} />
          <Legend wrapperStyle={{ fontSize: 12, color: "#9ca3af" }} iconType="circle" iconSize={8} />
          <ReferenceLine y={0} stroke="rgba(156,163,175,0.18)" />
          <Bar dataKey="unrealized" name="Unrealized" fill={GOLD} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
          <Bar dataKey="realized" name="Realized" fill={GOLD_DIM} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </section>
  );
}

// ── Token Table Rows ────────────────────────────────────────────────────────
export function TokenTableRow({ row, onClick }: { row: TokenPnlRow; onClick: () => void }) {
  const symbol = row.token_symbol ?? row.token_address;
  return (
    <tr className="border-t border-panel-border cursor-pointer hover:bg-white/5 transition-colors group" onClick={onClick}>
      <td className="py-3 pl-5 pr-4">
        <div className="flex items-center gap-3">
          <TokenBadge src={row.logo_url} symbol={symbol} name={row.token_name} address={row.token_address} className="h-9 w-9" textClassName="text-[11px]" />
          <div className="min-w-0">
            <p className="font-medium uppercase text-ivory">{symbol}</p>
            <p className="truncate text-xs text-slate-light">{row.token_name ?? row.canonical_symbol ?? row.token_address}</p>
          </div>
        </div>
      </td>
      <td className="py-3 pr-4 text-slate-light tabular-nums">{row.quantity.toLocaleString(undefined, { maximumFractionDigits: 4 })}</td>
      <td className="py-3 pr-4 text-slate-light tabular-nums">{fmtUsd(row.average_cost_basis_usd)}</td>
      <td className="py-3 pr-4 text-slate-light tabular-nums">{fmtUsd(row.last_price_usd)}</td>
      <td className="py-3 pr-4 text-ivory font-medium tabular-nums">{fmtUsd(row.market_value_usd)}</td>
      <td className={`py-3 pr-4 font-medium tabular-nums ${(row.unrealized_pnl_usd ?? 0) >= 0 ? "text-emerald-400" : "text-red-400"}`}>
        {fmtUsd(row.unrealized_pnl_usd)}
      </td>
      <td className="py-3 pr-4 tabular-nums">
        {row.realized_pnl_usd === 0 ? (
          <span className="group/tip relative inline-flex items-center gap-1 text-slate-warm">
            <span>—</span>
            <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border border-slate-warm/50 text-[9px] leading-none cursor-default select-none">i</span>
            <span className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 w-52 -translate-x-1/2 rounded-lg border border-panel-border bg-panel px-3 py-2 text-xs text-ivory-muted opacity-0 shadow-xl backdrop-blur-xl transition-opacity group-hover/tip:opacity-100">
              Realized P&amp;L is only calculated when you sell. Close this position to see gains or losses locked in here.
            </span>
          </span>
        ) : (
          <span className={`font-medium ${row.realized_pnl_usd >= 0 ? "text-emerald-400" : "text-red-400"}`}>
            {fmtUsd(row.realized_pnl_usd)}
          </span>
        )}
      </td>
      <td className="py-3 pr-5 pl-2 text-slate-warm group-hover:text-slate-light transition-colors">›</td>
    </tr>
  );
}

export function SoldTokenTableRow({ row, onClick }: { row: TokenPnlRow; onClick: () => void }) {
  const symbol = row.token_symbol ?? row.token_address;
  return (
    <tr className="border-t border-panel-border cursor-pointer hover:bg-white/5 transition-colors group" onClick={onClick}>
      <td className="py-3 pl-5 pr-4">
        <div className="flex items-center gap-3">
          <TokenBadge src={row.logo_url} symbol={symbol} name={row.token_name} address={row.token_address} className="h-9 w-9" textClassName="text-[11px]" />
          <div className="min-w-0">
            <p className="font-medium uppercase text-ivory">{symbol}</p>
            <p className="truncate text-xs text-slate-light">{row.token_name ?? row.canonical_symbol ?? row.token_address}</p>
          </div>
        </div>
      </td>
      <td className="py-3 pr-4 text-slate-light tabular-nums">{fmtUsd(row.average_cost_basis_usd)}</td>
      <td className="py-3 pr-4 text-slate-light tabular-nums">{fmtUsd(row.last_price_usd)}</td>
      <td className={`py-3 pr-4 font-medium tabular-nums ${row.realized_pnl_usd >= 0 ? "text-emerald-400" : "text-red-400"}`}>
        {fmtUsd(row.realized_pnl_usd)}
      </td>
      <td className="py-3 pr-5 pl-2 text-slate-warm group-hover:text-slate-light transition-colors">›</td>
    </tr>
  );
}
