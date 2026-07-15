/**
 * Per-chain registry of known concentrated-liquidity (NFT-position) DEX deployments.
 *
 * All addresses were confirmed against the respective block explorer's verified-contract
 * labels before being added here. Wrong addresses fail silently (zero positions found),
 * so never add an entry without checking.
 *
 * To add a new chain: add an entry to CL_PROTOCOLS_BY_CHAIN and AERODROME_V2_FACTORIES
 * (if applicable). The rest of the pipeline reads from these registries.
 */

export type ClProtocol = 'uniswap_v3' | 'aerodrome_slipstream' | 'uniswap_v3_ethereum' | 'uniswap_v3_arbitrum' | 'uniswap_v3_optimism' | 'uniswap_v3_polygon'

export interface ClProtocolConfig {
  protocol: ClProtocol
  protocolVersion: string
  factoryAddress: `0x${string}`
  positionManagerAddress: `0x${string}`
  /** Slipstream pools are keyed by tickSpacing; Uniswap V3 pools are keyed by fee tier. */
  poolDiscriminator: 'fee' | 'tickSpacing'
}

// ── Per-chain CL protocol configs ─────────────────────────────────────────────

const BASE_CL_PROTOCOLS: Record<string, ClProtocolConfig> = {
  uniswap_v3: {
    protocol: 'uniswap_v3',
    protocolVersion: 'v3',
    // Basescan: "Uniswap V3: Pool Factory" (verified, exact match)
    factoryAddress: '0x33128a8fC17869897dcE68Ed026d694621f6FDfD',
    // Basescan: "Uniswap V3: Nonfungible Position Manager" (verified, exact match)
    positionManagerAddress: '0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1',
    poolDiscriminator: 'fee',
  },
  aerodrome_slipstream: {
    protocol: 'aerodrome_slipstream',
    protocolVersion: 'slipstream',
    // Basescan: "CLFactory" (verified, exact match) — getPool/createPool keyed by tickSpacing
    factoryAddress: '0xf8f2eB4940CFE7d13603DDDD87f123820Fc061Ef',
    // Basescan: "Slipstream Position NFT" / NonfungiblePositionManager (verified, exact match)
    positionManagerAddress: '0xe1f8cd9AC4e4A65F54f38a5CdAfCA44f6dD68b53',
    poolDiscriminator: 'tickSpacing',
  },
}

const ETHEREUM_CL_PROTOCOLS: Record<string, ClProtocolConfig> = {
  uniswap_v3: {
    protocol: 'uniswap_v3_ethereum',
    protocolVersion: 'v3',
    // Etherscan: "Uniswap V3: Factory" (verified)
    factoryAddress: '0x1F98431c8aD98523631AE4a59f267346ea31F984',
    // Etherscan: "Uniswap V3: Positions NFT" (verified)
    positionManagerAddress: '0xC36442b4a4522E871399CD717aBDD847Ab11FE88',
    poolDiscriminator: 'fee',
  },
}

const ARBITRUM_CL_PROTOCOLS: Record<string, ClProtocolConfig> = {
  uniswap_v3: {
    protocol: 'uniswap_v3_arbitrum',
    protocolVersion: 'v3',
    // Arbiscan: "Uniswap V3: Factory" (verified)
    factoryAddress: '0x1F98431c8aD98523631AE4a59f267346ea31F984',
    // Arbiscan: "Uniswap V3: Positions NFT" (verified)
    positionManagerAddress: '0xC36442b4a4522E871399CD717aBDD847Ab11FE88',
    poolDiscriminator: 'fee',
  },
}

const OPTIMISM_CL_PROTOCOLS: Record<string, ClProtocolConfig> = {
  uniswap_v3: {
    protocol: 'uniswap_v3_optimism',
    protocolVersion: 'v3',
    // Optimistic Etherscan: "Uniswap V3: Factory" (verified)
    factoryAddress: '0x1F98431c8aD98523631AE4a59f267346ea31F984',
    // Optimistic Etherscan: "Uniswap V3: Positions NFT" (verified)
    positionManagerAddress: '0xC36442b4a4522E871399CD717aBDD847Ab11FE88',
    poolDiscriminator: 'fee',
  },
}

const POLYGON_CL_PROTOCOLS: Record<string, ClProtocolConfig> = {
  uniswap_v3: {
    protocol: 'uniswap_v3_polygon',
    protocolVersion: 'v3',
    // Polygonscan: "Uniswap V3: Factory" (verified)
    factoryAddress: '0x1F98431c8aD98523631AE4a59f267346ea31F984',
    // Polygonscan: "Uniswap V3: Positions NFT" (verified)
    positionManagerAddress: '0xC36442b4a4522E871399CD717aBDD847Ab11FE88',
    poolDiscriminator: 'fee',
  },
}

/** CL protocol configs keyed by chain ID. */
export const CL_PROTOCOLS_BY_CHAIN: Record<number, Record<string, ClProtocolConfig>> = {
  8453: BASE_CL_PROTOCOLS,
  1: ETHEREUM_CL_PROTOCOLS,
  42161: ARBITRUM_CL_PROTOCOLS,
  10: OPTIMISM_CL_PROTOCOLS,
  137: POLYGON_CL_PROTOCOLS,
}

// ── Legacy export — keeps existing callers compiling without changes ────────
// These are the Base (8453) configs re-exported under the original names.

export const CL_PROTOCOLS: Record<ClProtocol, ClProtocolConfig> = BASE_CL_PROTOCOLS as Record<ClProtocol, ClProtocolConfig>

export const CL_POSITION_MANAGER_ADDRESSES: `0x${string}`[] = Object.values(BASE_CL_PROTOCOLS).map(
  (config) => config.positionManagerAddress,
)

/** NFT position manager addresses for a given chain ID. */
export function getPositionManagerAddresses(chainId: number): `0x${string}`[] {
  const protocols = CL_PROTOCOLS_BY_CHAIN[chainId] ?? {}
  return Object.values(protocols).map((c) => c.positionManagerAddress)
}

// ── Aerodrome V2 (Base-only) ───────────────────────────────────────────────

/**
 * Aerodrome V2 — classic constant-product AMM (like Uniswap V2) on Base.
 * LP shares are fungible ERC-20 tokens minted by the pool contract itself
 * (pool address == LP token address), so there are no NFT position managers.
 * Detection: wallet holds/held LP tokens whose `factory()` view returns this address.
 */
export const AERODROME_V2_FACTORY: `0x${string}` = '0x420DD381b31aEf6683db6B902084cB0FFECe40Da'

/** V2 factory addresses keyed by chain ID (only Base supported so far). */
export const AERODROME_V2_FACTORIES: Record<number, `0x${string}` | undefined> = {
  8453: AERODROME_V2_FACTORY,
}

// ── Uniswap V4 (Base) ─────────────────────────────────────────────────────

/**
 * Uniswap V4 has no per-pool deployed contract (pools are identified by a
 * PoolId hashed from a PoolKey struct, state lives in a singleton
 * PoolManager) — reading live price/tick state needs different machinery
 * than the V3-style factory.getPool()/pool.slot0() pattern above. For now
 * we only detect that a V4 position exists (so it shows up as "open,
 * valuation pending" rather than being invisible) via its PositionManager's
 * ERC-721 transfers; full valuation is a separate follow-up.
 */
export const UNISWAP_V4_POSITION_MANAGER: `0x${string}` = '0x7c5F5A4bBD8fD63184577525326123B519429bDC'

/** Uniswap V4 position manager addresses keyed by chain ID (Base only for now). */
export const UNISWAP_V4_POSITION_MANAGERS: Record<number, `0x${string}` | undefined> = {
  8453: UNISWAP_V4_POSITION_MANAGER,
}
