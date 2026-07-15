/**
 * Chain configuration registry.
 *
 * Every EVM chain the indexer supports is declared here. Adding a new chain
 * is a two-step change:
 *   1. Add an entry to CHAIN_CONFIGS below.
 *   2. Set the matching RPC env vars in wrangler.toml / wrangler secret put.
 *
 * Nothing else needs to change — the cron loops, RPC factory, price fetcher,
 * and block-explorer URL helper all read from this registry.
 */

export interface ChainConfig {
  /** EVM chain ID */
  chainId: number
  /** Human-readable name shown in the UI */
  name: string
  /** wrangler.toml [vars] key for the public fallback RPC URL */
  rpcEnvKey: string
  /** wrangler secret name for the Alchemy RPC URL (optional) */
  alchemyEnvKey?: string
  /** wrangler secret name for the Infura RPC URL (optional) */
  infuraEnvKey?: string
  /** Public RPC fallback URLs tried in order when no secret is set */
  publicRpcFallbacks: string[]
  /** DexScreener network slug used in /tokens/v1/{slug}/{addresses} */
  dexScreenerSlug: string
  /** Block explorer base URL — used to build tx and address links */
  blockExplorerUrl: string
  /** Approximate block number for 2026-01-01 UTC — used as initial sync cursor */
  initialSyncBlock: number
  /** Whether this chain is currently active (indexed by crons) */
  active: boolean
}

export const CHAIN_CONFIGS: Record<number, ChainConfig> = {
  // ── Base (8453) ────────────────────────────────────────────────────────────
  8453: {
    chainId: 8453,
    name: 'Base',
    rpcEnvKey: 'BASE_RPC_URL',
    alchemyEnvKey: 'ALCHEMY_BASE_RPC_URL',
    infuraEnvKey: 'INFURA_BASE_RPC_URL',
    publicRpcFallbacks: [
      'https://mainnet.base.org',
      'https://base-rpc.publicnode.com',
      'https://base.publicnode.com',
    ],
    dexScreenerSlug: 'base',
    blockExplorerUrl: 'https://basescan.org',
    initialSyncBlock: 40_000_000,
    active: true,
  },

  // ── Ethereum mainnet (1) ───────────────────────────────────────────────────
  1: {
    chainId: 1,
    name: 'Ethereum',
    rpcEnvKey: 'ETH_RPC_URL',
    alchemyEnvKey: 'ALCHEMY_ETH_RPC_URL',
    infuraEnvKey: 'INFURA_ETH_RPC_URL',
    publicRpcFallbacks: [
      'https://eth-rpc.publicnode.com',
      'https://ethereum.publicnode.com',
    ],
    dexScreenerSlug: 'ethereum',
    blockExplorerUrl: 'https://etherscan.io',
    initialSyncBlock: 21_500_000,
    active: true,
  },

  // ── Arbitrum One (42161) ───────────────────────────────────────────────────
  42161: {
    chainId: 42161,
    name: 'Arbitrum',
    rpcEnvKey: 'ARBITRUM_RPC_URL',
    alchemyEnvKey: 'ALCHEMY_ARBITRUM_RPC_URL',
    infuraEnvKey: 'INFURA_ARBITRUM_RPC_URL',
    publicRpcFallbacks: [
      'https://arb1.arbitrum.io/rpc',
      'https://arbitrum-one-rpc.publicnode.com',
    ],
    dexScreenerSlug: 'arbitrum',
    blockExplorerUrl: 'https://arbiscan.io',
    initialSyncBlock: 280_000_000,
    active: true,
  },

  // ── Optimism (10) ──────────────────────────────────────────────────────────
  10: {
    chainId: 10,
    name: 'Optimism',
    rpcEnvKey: 'OPTIMISM_RPC_URL',
    alchemyEnvKey: 'ALCHEMY_OPTIMISM_RPC_URL',
    infuraEnvKey: 'INFURA_OPTIMISM_RPC_URL',
    publicRpcFallbacks: [
      'https://mainnet.optimism.io',
      'https://optimism-rpc.publicnode.com',
    ],
    dexScreenerSlug: 'optimism',
    blockExplorerUrl: 'https://optimistic.etherscan.io',
    initialSyncBlock: 130_000_000,
    active: true,
  },

  // ── Polygon PoS (137) ──────────────────────────────────────────────────────
  137: {
    chainId: 137,
    name: 'Polygon',
    rpcEnvKey: 'POLYGON_RPC_URL',
    alchemyEnvKey: 'ALCHEMY_POLYGON_RPC_URL',
    infuraEnvKey: 'INFURA_POLYGON_RPC_URL',
    publicRpcFallbacks: [
      'https://polygon-rpc.com',
      'https://polygon-bor-rpc.publicnode.com',
    ],
    dexScreenerSlug: 'polygon',
    blockExplorerUrl: 'https://polygonscan.com',
    initialSyncBlock: 68_000_000,
    active: true,
  },
}

/** All chains currently active in the indexer. */
export const ACTIVE_CHAINS: ChainConfig[] = Object.values(CHAIN_CONFIGS).filter((c) => c.active)

/** Look up a chain config; throws if the chain ID is unknown. */
export function getChainConfig(chainId: number): ChainConfig {
  const cfg = CHAIN_CONFIGS[chainId]
  if (!cfg) throw new Error(`Unknown chain ID: ${chainId}`)
  return cfg
}

/** Build a transaction URL for any supported chain. */
export function txUrl(chainId: number, txHash: string): string {
  const cfg = CHAIN_CONFIGS[chainId]
  const base = cfg?.blockExplorerUrl ?? 'https://basescan.org'
  return `${base}/tx/${txHash}`
}

/** Build an address URL for any supported chain. */
export function addressUrl(chainId: number, address: string): string {
  const cfg = CHAIN_CONFIGS[chainId]
  const base = cfg?.blockExplorerUrl ?? 'https://basescan.org'
  return `${base}/address/${address}`
}
