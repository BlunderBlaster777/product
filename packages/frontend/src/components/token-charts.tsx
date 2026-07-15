"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import type { ApexChartProps } from "react-apexcharts";
import type { ComponentType } from "react";
import { api } from "@/lib/api";
import { usePolling } from "@/lib/use-polling";
import { fmtUsd, fmtUsdCompact, CARD_CLASS } from "@/components/charts";
import type { PricePoint, TokenPnlHistoryResponse, LiquidityPositionHistoryResponse } from "@/lib/types";

const REFRESH_MS = 60_000;

// Palette — APY Atlas dark mode inspired
const GOLD = "#c9a84c";
const EMERALD = "#34d399";
const BLUE = "#5b8ef0";
const AMBER = "#f59e0b";
const AXIS_COLOR = "#8892a6";
const GRID_COLOR = "rgba(255,255,255,0.06)";
const TOOLTIP_BG = "#141720";

const ApexChart = dynamic<ApexChartProps>(
  () => import("react-apexcharts").then((m) => m.default as ComponentType<ApexChartProps>),
  { ssr: false },
);

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

const RANGES = [
  { label: "2026", fromFixed: "2026-01-01", days: null as number | null },
  { label: "1Y",   fromFixed: null,          days: 365 },
  { label: "All",  fromFixed: null,          days: null },
];
type RangeLabel = typeof RANGES[number]["label"];

function rangeFrom(label: RangeLabel): string {
  const r = RANGES.find((x) => x.label === label)!;
  if (r.fromFixed) return r.fromFixed;
  if (r.days)      return daysAgo(r.days);
  return "";
}

function baseAreaOptions(color: string): ApexCharts.ApexOptions {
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
      labels: { style: { colors: AXIS_COLOR, fontSize: "11px" }, rotate: 0 },
      axisBorder: { show: false },
      axisTicks: { show: false },
    },
    yaxis: {
      labels: {
        style: { colors: AXIS_COLOR, fontSize: "11px" },
        formatter: (v: number) => fmtUsdCompact(v),
      },
    },
    grid: { borderColor: GRID_COLOR, strokeDashArray: 0 },
    tooltip: {
      theme: "dark",
      style: { fontSize: "12px" },
      y: { formatter: (v: number) => fmtUsd(v) },
    },
    legend: { labels: { colors: AXIS_COLOR } },
  };
}

function baseLineOptions(): ApexCharts.ApexOptions {
  return {
    chart: {
      type: "line",
      background: "transparent",
      toolbar: { show: false },
      zoom: { enabled: false },
      animations: { enabled: false },
    },
    theme: { mode: "dark" },
    stroke: { curve: "smooth", width: [2.5, 1.5, 1.5] },
    dataLabels: { enabled: false },
    markers: { size: 0 },
    xaxis: {
      labels: { style: { colors: AXIS_COLOR, fontSize: "11px" }, rotate: 0 },
      axisBorder: { show: false },
      axisTicks: { show: false },
    },
    yaxis: {
      labels: {
        style: { colors: AXIS_COLOR, fontSize: "11px" },
        formatter: (v: number) => fmtUsdCompact(v),
      },
    },
    grid: { borderColor: GRID_COLOR, strokeDashArray: 0 },
    tooltip: {
      theme: "dark",
      style: { fontSize: "12px" },
      y: { formatter: (v: number) => fmtUsd(v) },
    },
    legend: { labels: { colors: AXIS_COLOR } },
  };
}

function RangeToggle({ range, onChange }: { range: RangeLabel; onChange: (r: RangeLabel) => void }) {
  return (
    <div className="flex gap-1 bg-panel-solid rounded-lg p-1 text-xs">
      {RANGES.map((r) => (
        <button
          type="button"
          key={r.label}
          onClick={() => onChange(r.label as RangeLabel)}
          className={`px-2.5 py-1 rounded-md transition-colors ${
            range === r.label ? "bg-gold/10 text-gold border border-gold/20 font-medium" : "text-slate-light hover:text-ivory border border-transparent"
          }`}
        >
          {r.label}
        </button>
      ))}
    </div>
  );
}

// ── Price History ─────────────────────────────────────────────────────────
export function PriceHistoryChart({ symbol, avgCost }: { symbol: string; avgCost: number | null }) {
  const [range, setRange] = useState<RangeLabel>("2026");
  const [points, setPoints] = useState<PricePoint[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  usePolling(
    () => {
      const from = rangeFrom(range);
      api
        .get<PricePoint[]>(`/api/prices/${symbol.toLowerCase()}${from ? `?from=${from}` : ""}`)
        .then((data) => setPoints(data))
        .catch(() => setError("No price history for this token."));
    },
    REFRESH_MS,
    [symbol, range],
  );

  const series = points
    ? [{ name: "Price", data: points.map((p) => p.price_usd) }]
    : [];

  const annotations: ApexCharts.ApexOptions["annotations"] = avgCost != null
    ? {
        yaxis: [{
          y: avgCost,
          borderColor: AMBER,
          strokeDashArray: 4,
          label: {
            text: "Avg cost",
            style: { color: AMBER, background: TOOLTIP_BG, fontSize: "11px" },
            position: "right",
          },
        }],
      }
    : {};

  const options: ApexCharts.ApexOptions = {
    ...baseAreaOptions(GOLD),
    xaxis: {
      ...baseAreaOptions(GOLD).xaxis,
      categories: points?.map((p) => p.price_date) ?? [],
    },
    annotations,
  };

  return (
    <section className={CARD_CLASS}>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-semibold text-ivory">Price</h2>
        <RangeToggle range={range} onChange={setRange} />
      </div>

      {error && <p className="text-sm text-slate-warm py-8 text-center">{error}</p>}
      {!error && !points && <p className="text-sm text-slate-warm py-8 text-center">Loading…</p>}
      {!error && points && points.length === 0 && (
        <p className="text-sm text-slate-warm py-8 text-center">No price history for this token.</p>
      )}
      {!error && points && points.length > 0 && (
        <ApexChart type="area" series={series} options={options} height={280} width="100%" />
      )}
    </section>
  );
}

// ── PnL History ───────────────────────────────────────────────────────────
export function PnlHistoryChart({
  accountId,
  walletAddress,
  tokenAddress,
}: {
  accountId: string;
  walletAddress: string;
  tokenAddress: string;
}) {
  const [data, setData] = useState<TokenPnlHistoryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  usePolling(
    () => {
      api
        .get<TokenPnlHistoryResponse>(`/api/accounts/${accountId}/pnl/tokens/${walletAddress}/${tokenAddress}/history`, true)
        .then((res) => setData(res))
        .catch(() => setError("Couldn't load PnL history for this token."));
    },
    REFRESH_MS,
    [accountId, walletAddress, tokenAddress],
  );

  const filtered = data?.points.filter((p) => p.date >= "2026-01-01") ?? [];

  const series: { name: string; data: (number | null)[] }[] = [
    { name: "Total Profit/Loss", data: filtered.map((p) => p.total_pnl_usd ?? null) as (number | null)[] },
    { name: "Unrealized",        data: filtered.map((p) => p.unrealized_pnl_usd ?? null) as (number | null)[] },
    { name: "Realized",          data: filtered.map((p) => p.realized_pnl_usd) },
  ];

  const options: ApexCharts.ApexOptions = {
    ...baseLineOptions(),
    colors: [EMERALD, GOLD, BLUE],
    stroke: { curve: "smooth", width: [2.5, 1.5, 1.5], dashArray: [0, 4, 4] },
    xaxis: {
      ...baseLineOptions().xaxis,
      categories: filtered.map((p) => p.date),
    },
    annotations: {
      yaxis: [{
        y: 0,
        borderColor: "rgba(156,163,175,0.18)",
        strokeDashArray: 0,
      }],
    },
  };

  return (
    <section className={CARD_CLASS}>
      <h2 className="text-sm font-semibold text-ivory mb-4">PnL Since First Purchase</h2>

      {error && <p className="text-sm text-slate-warm py-8 text-center">{error}</p>}
      {!error && !data && <p className="text-sm text-slate-warm py-8 text-center">Loading…</p>}
      {!error && data && (!data.available || data.points.length === 0) && (
        <p className="text-sm text-slate-warm py-8 text-center">No PnL history yet — this token has no recorded acquisitions.</p>
      )}
      {!error && data && data.available && data.points.length > 0 && (
        <>
          <p className="text-xs text-slate-warm mb-3">First purchased {data.points[0].date}</p>
          <ApexChart type="line" series={series} options={options} height={280} width="100%" />
        </>
      )}
    </section>
  );
}

function fmtDateTime(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleString();
}

// ── LP Position History ───────────────────────────────────────────────────
export function LiquidityPositionHistoryChart({ accountId, positionId }: { accountId: string; positionId: string }) {
  const [data, setData] = useState<LiquidityPositionHistoryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  usePolling(
    () => {
      api
        .get<LiquidityPositionHistoryResponse>(`/api/accounts/${accountId}/pnl/liquidity/${positionId}/history`, true)
        .then((res) => setData(res))
        .catch(() => setError("Couldn't load history for this position."));
    },
    REFRESH_MS,
    [accountId, positionId],
  );

  const hasIlData = data?.points.some((p) => p.hodl_benchmark_value_usd != null) ?? false;
  const filtered = data?.points.filter((p) => p.snapshot_at >= 1735689600) ?? [];

  const valueSeries = { name: "Position Value", data: filtered.map((p) => p.position_value_usd ?? null) as (number | null)[] };
  const hodlSeries  = { name: "If You'd Just Held", data: filtered.map((p) => p.hodl_benchmark_value_usd ?? null) as (number | null)[] };
  const series: { name: string; data: (number | null)[] }[] = hasIlData ? [valueSeries, hodlSeries] : [valueSeries];

  const colors = hasIlData ? [GOLD, AMBER] : [GOLD];
  const dashArray = hasIlData ? [0, 4] : [0];
  const widths = hasIlData ? [2.5, 1.5] : [2.5];

  const options: ApexCharts.ApexOptions = {
    ...baseAreaOptions(GOLD),
    colors,
    stroke: { curve: "smooth", width: widths, dashArray },
    fill: hasIlData
      ? {
          type: "gradient",
          gradient: {
            type: "vertical",
            shadeIntensity: 1,
            opacityFrom: 0.45,
            opacityTo: 0.03,
          },
        }
      : baseAreaOptions(GOLD).fill,
    xaxis: {
      ...baseAreaOptions(GOLD).xaxis,
      categories: filtered.map((p) => fmtDateTime(p.snapshot_at)),
    },
  };

  return (
    <section className={CARD_CLASS}>
      <h2 className="text-sm font-semibold text-ivory mb-4">Position Value Over Time</h2>

      {error && <p className="text-sm text-slate-warm py-8 text-center">{error}</p>}
      {!error && !data && <p className="text-sm text-slate-warm py-8 text-center">Loading…</p>}
      {!error && data && (!data.available || filtered.length < 2) && (
        <p className="text-sm text-slate-warm py-8 text-center">No history yet — this builds up with each sync.</p>
      )}
      {!error && data && data.available && filtered.length >= 2 && (
        <>
          <ApexChart type="area" series={series} options={options} height={260} width="100%" />
          {!hasIlData && (
            <p className="mt-3 text-xs text-slate-warm">
              HODL benchmark and impermanent loss aren&apos;t available for this position — its deposit/withdraw history couldn&apos;t be reconstructed.
            </p>
          )}
        </>
      )}
    </section>
  );
}

// ── LP Events List ────────────────────────────────────────────────────────
export function LiquidityPositionEventsList({ accountId, positionId }: { accountId: string; positionId: string }) {
  const [data, setData] = useState<LiquidityPositionHistoryResponse | null>(null);

  usePolling(
    () => {
      api
        .get<LiquidityPositionHistoryResponse>(`/api/accounts/${accountId}/pnl/liquidity/${positionId}/history`, true)
        .then((res) => setData(res))
        .catch(() => {});
    },
    REFRESH_MS,
    [accountId, positionId],
  );

  if (!data || data.events.length === 0) return null;

  return (
    <section className={CARD_CLASS}>
      <h2 className="text-sm font-semibold text-ivory mb-4">Position Events</h2>
      <ul className="divide-y divide-panel-border">
        {data.events.map((e) => (
          <li key={`${e.tx_hash}-${e.block_timestamp}`} className="flex items-center justify-between gap-3 py-2.5 text-sm">
            <div>
              <span className="rounded-full bg-panel-solid px-2 py-0.5 text-[11px] font-medium uppercase text-slate-light">{e.event_type}</span>
              <span className="ml-2 text-slate-warm text-xs">{fmtDateTime(e.block_timestamp)}</span>
            </div>
            <span className="font-medium text-ivory tabular-nums">{fmtUsd(e.gross_value_usd)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

