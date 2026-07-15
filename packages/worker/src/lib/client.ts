import { createPublicClient, http } from 'viem'
import { base, mainnet, arbitrum, optimism, polygon } from 'viem/chains'
import type { Chain } from 'viem'
import type { Env } from '../types'
import { getChainConfig } from './chains'

const VIEM_CHAINS: Record<number, Chain> = {
  8453: base,
  1: mainnet,
  42161: arbitrum,
  10: optimism,
  137: polygon,
}

/**
 * Build a public viem client for the given chain ID.
 * Prefers premium RPC URLs (Alchemy > Infura) over the public fallback in
 * the chain config, since public endpoints rate-limit hard under LP/CL read volume.
 */
export function getPublicClient(env: Env, chainId: number = 8453) {
  const cfg = getChainConfig(chainId)
  const chain = VIEM_CHAINS[chainId]
  if (!chain) throw new Error(`No viem chain registered for chainId ${chainId}`)

  // Read chain-keyed env vars dynamically — e.g. env['ALCHEMY_8453_RPC_URL']
  const envRecord = env as unknown as Record<string, string | undefined>
  const alchemyUrl = cfg.alchemyEnvKey ? envRecord[cfg.alchemyEnvKey] : undefined
  const infuraUrl = cfg.infuraEnvKey ? envRecord[cfg.infuraEnvKey] : undefined
  const publicUrl = cfg.rpcEnvKey ? envRecord[cfg.rpcEnvKey] : undefined

  const rpcUrl = alchemyUrl || infuraUrl || publicUrl || cfg.publicRpcFallbacks[0] || undefined

  return createPublicClient({ chain, transport: http(rpcUrl) })
}
