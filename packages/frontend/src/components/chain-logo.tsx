"use client";

import { useState } from "react";
import { getChain } from "@/lib/chains";

interface ChainLogoProps {
  chainId: number;
  /** Badge diameter in pixels (default: 20) */
  size?: number;
}

export function ChainLogo({ chainId, size = 20 }: ChainLogoProps) {
  const chain = getChain(chainId);
  const [broken, setBroken] = useState(false);
  const fontSize = Math.max(8, Math.round(size * 0.45));

  if (chain.logoSrc && !broken) {
    return (
      <span
        aria-label={chain.name}
        title={chain.name}
        className="inline-flex shrink-0 overflow-hidden rounded-full border border-panel-border bg-graphite"
        style={{ width: size, height: size }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={chain.logoSrc}
          alt={chain.name}
          width={size}
          height={size}
          className="h-full w-full object-cover"
          onError={() => setBroken(true)}
        />
      </span>
    );
  }

  return (
    <span
      aria-label={chain.name}
      title={chain.name}
      className="inline-flex shrink-0 items-center justify-center rounded-full font-extrabold text-white"
      style={{
        width: size,
        height: size,
        backgroundColor: chain.accentColor,
        fontSize,
        lineHeight: 1,
      }}
    >
      {chain.ticker.slice(0, 1)}
    </span>
  );
}
