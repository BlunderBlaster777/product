"use client";

import { useMemo, useState } from "react";

const KNOWN_TOKEN_ART: Record<string, string> = {
  // ── Native / cross-chain ──────────────────────────────────────────
  BTC:    "/tokens/btc.png",
  ETH:    "/tokens/eth.png",
  WETH:   "/tokens/weth.png",
  WBTC:   "/tokens/wbtc.png",
  // ── Stablecoins ───────────────────────────────────────────────────
  USDC:   "/tokens/usdc.png",
  USDT:   "/tokens/usdt.png",
  DAI:    "/tokens/dai.png",
  // ── DeFi blue-chips ───────────────────────────────────────────────
  AAVE:   "/tokens/aave.png",
  UNI:    "/tokens/uni.png",
  LINK:   "/tokens/link.png",
  MKR:    "/tokens/mkr.png",
  COMP:   "/tokens/comp.png",
  SNX:    "/tokens/snx.png",
  LDO:    "/tokens/ldo.png",
  STETH:  "/tokens/steth.png",
  CRV:    "/tokens/crv.png",
  ENS:    "/tokens/ens.png",
  PENDLE: "/tokens/pendle.png",
  // ── Arbitrum ──────────────────────────────────────────────────────
  ARB:    "/tokens/arb.png",
  GMX:    "/tokens/gmx.png",
  RDNT:   "/tokens/rdnt.png",
  MAGIC:  "/tokens/magic.png",
  // ── Optimism ──────────────────────────────────────────────────────
  OP:     "/tokens/op.png",
  VELO:   "/tokens/velo.png",
  // ── Polygon ───────────────────────────────────────────────────────
  MATIC:  "/tokens/matic.png",
  POL:    "/tokens/matic.png",
  QUICK:  "/tokens/quick.png",
  // ── Base-native ───────────────────────────────────────────────────
  AERO:   "/tokens/aero.png",
  DEGEN:  "/tokens/degen.png",
  CBBTC:  "/tokens/cbbtc.webp",
  CBETH:  "/tokens/cbeth.png",
  BRETT:  "/tokens/brett.png",
  TOSHI:  "/tokens/toshi.png",
  VVV:    "/tokens/vvv.png",
};

const KNOWN_TOKEN_ART_BY_ADDRESS: Record<string, string> = {
  // Base
  "0xacfe6019ed1a7dc6f7b508c02d1b04ec88cc21bf": KNOWN_TOKEN_ART.VVV,
  "0xc9034c3e7f58003e6ae0c8438e7c8f4598d5acaa": KNOWN_TOKEN_ART.DEGEN,
  "0x4b0aaf3ebb163dd45f663b38b6d93f6093ebc2d3": KNOWN_TOKEN_ART.TOSHI,
  "0x940181a94a35a4569e4529a3cdfb74e38fd98631": KNOWN_TOKEN_ART.AERO,
  "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf": KNOWN_TOKEN_ART.CBBTC,
  "0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec22": KNOWN_TOKEN_ART.CBETH,
  "0x4200000000000000000000000000000000000006": KNOWN_TOKEN_ART.WETH,   // Base WETH
  "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913": KNOWN_TOKEN_ART.USDC,  // Base USDC
  // Ethereum
  "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2": KNOWN_TOKEN_ART.WETH,
  "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48": KNOWN_TOKEN_ART.USDC,
  "0xdac17f958d2ee523a2206206994597c13d831ec7": KNOWN_TOKEN_ART.USDT,
  "0x6b175474e89094c44da98b954eedeac495271d0f": KNOWN_TOKEN_ART.DAI,
  "0x514910771af9ca656af840dff83e8264ecf986ca": KNOWN_TOKEN_ART.LINK,
  "0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9": KNOWN_TOKEN_ART.AAVE,
  "0x1f9840a85d5af5bf1d1762f925bdaddc4201f984": KNOWN_TOKEN_ART.UNI,
  "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599": KNOWN_TOKEN_ART.WBTC,
  "0x9f8f72aa9304c8b593d555f12ef6589cc3a579a2": KNOWN_TOKEN_ART.MKR,
  "0xc00e94cb662c3520282e6f5717214004a7f26888": KNOWN_TOKEN_ART.COMP,
  "0xc011a73ee8576fb46f5e1c5751ca3b9fe0af2a6f": KNOWN_TOKEN_ART.SNX,
  "0x5a98fcbea516cf06857215779fd812ca3bef1b32": KNOWN_TOKEN_ART.LDO,
  "0xae7ab96520de3a18e5e111b5eaab095312d7fe84": KNOWN_TOKEN_ART.STETH,
  "0xd533a949740bb3306d119cc777fa900ba034cd52": KNOWN_TOKEN_ART.CRV,
  "0xc18360217d8f7ab5e7c516566761ea12ce7f9d72": KNOWN_TOKEN_ART.ENS,
  "0x808507121b80c02388fad14726482e061b8da827": KNOWN_TOKEN_ART.PENDLE,
  // Arbitrum
  "0x912ce59144191c1204e64559fe8253a0e49e6548": KNOWN_TOKEN_ART.ARB,
  "0xfc5a1a6eb076a2c7ad06ed22c90d7e710e35ad0a": KNOWN_TOKEN_ART.GMX,
  "0x3082cc23568ea640225c2467653db90e9250aaa0": KNOWN_TOKEN_ART.RDNT,
  "0x539bde0d7dbd336b79148aa742883198bbf60342": KNOWN_TOKEN_ART.MAGIC,
  // Optimism
  "0x4200000000000000000000000000000000000042": KNOWN_TOKEN_ART.OP,
  "0x9560e827af36c94d2ac33a39bce1fe78631088db": KNOWN_TOKEN_ART.VELO,
  // Polygon
  "0x0000000000000000000000000000000000001010": KNOWN_TOKEN_ART.MATIC,
  "0xb5c064f955d8e7f38fe0460c556a72987494ee17": KNOWN_TOKEN_ART.QUICK,
};

function initialsFrom(label: string): string {
  const compact = label.trim();
  if (!compact) return "?";
  const words = compact.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0] ?? ""}${words[1][0] ?? ""}`.toUpperCase();
  return compact.slice(0, 2).toUpperCase();
}

function hueFrom(label: string): number {
  let hash = 0;
  for (let index = 0; index < label.length; index += 1) {
    hash = (hash * 31 + label.charCodeAt(index)) % 360;
  }
  return hash;
}

function FallbackCircle({ label, className, textClassName }: { label: string; className: string; textClassName: string }) {
  const background = useMemo(() => `hsl(${hueFrom(label)} 32% 24%)`, [label]);
  const foreground = useMemo(() => `hsl(${hueFrom(label)} 55% 82%)`, [label]);

  return (
    <div className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-panel-border ${className}`} style={{ backgroundColor: background, color: foreground }}>
      <span className={`select-none font-semibold ${textClassName}`}>{initialsFrom(label)}</span>
    </div>
  );
}

function ImageCircle({ src, alt, fallbackLabel, className, textClassName }: { src: string | null | undefined; alt: string; fallbackLabel: string; className: string; textClassName: string }) {
  const [broken, setBroken] = useState(false);

  if (!src || broken) {
    return <FallbackCircle label={fallbackLabel} className={className} textClassName={textClassName} />;
  }

  return (
    <div className={`shrink-0 overflow-hidden rounded-full border border-panel-border bg-graphite ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} className="h-full w-full object-cover" onError={() => setBroken(true)} />
    </div>
  );
}

export function AvatarBadge({ src, label, className = "h-12 w-12", textClassName = "text-sm" }: { src?: string | null; label: string; className?: string; textClassName?: string }) {
  return <ImageCircle src={src} alt={`${label} avatar`} fallbackLabel={label} className={className} textClassName={textClassName} />;
}

export function TokenBadge({ src, symbol, name, address, className = "h-9 w-9", textClassName = "text-xs" }: { src?: string | null; symbol: string; name?: string | null; address?: string | null; className?: string; textClassName?: string }) {
  const label = name || symbol;
  const resolvedSrc = src || (address ? KNOWN_TOKEN_ART_BY_ADDRESS[address.toLowerCase()] : null) || KNOWN_TOKEN_ART[symbol.toUpperCase()] || null;
  return <ImageCircle src={resolvedSrc} alt={`${label} token`} fallbackLabel={symbol} className={className} textClassName={textClassName} />;
}