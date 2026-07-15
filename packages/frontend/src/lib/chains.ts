/** Chain metadata shared by frontend components. */
export interface FrontendChainConfig {
  chainId: number
  name: string
  /** Short ticker used in UI badges */
  ticker: string
  /** Block explorer base URL (no trailing slash) */
  blockExplorerUrl: string
  /** Tailwind / hex accent color for chain badge fallback */
  accentColor: string
  /** Path to chain logo image in /public/chains/ */
  logoSrc: string
}

export const FRONTEND_CHAINS: Record<number, FrontendChainConfig> = {
  8453: {
    chainId: 8453,
    name: 'Base',
    ticker: 'BASE',
    blockExplorerUrl: 'https://basescan.org',
    accentColor: '#0052ff',
    logoSrc: '/chains/base.svg',
  },
  1: {
    chainId: 1,
    name: 'Ethereum',
    ticker: 'ETH',
    blockExplorerUrl: 'https://etherscan.io',
    accentColor: '#627eea',
    logoSrc: '/chains/ethereum.png',
  },
  42161: {
    chainId: 42161,
    name: 'Arbitrum',
    ticker: 'ARB',
    blockExplorerUrl: 'https://arbiscan.io',
    accentColor: '#2d374b',
    logoSrc: '/chains/arbitrum.jpg',
  },
  10: {
    chainId: 10,
    name: 'Optimism',
    ticker: 'OP',
    blockExplorerUrl: 'https://optimistic.etherscan.io',
    accentColor: '#ff0420',
    logoSrc: '/chains/optimism.png',
  },
  137: {
    chainId: 137,
    name: 'Polygon',
    ticker: 'MATIC',
    blockExplorerUrl: 'https://polygonscan.com',
    accentColor: '#8247e5',
    logoSrc: '/chains/polygon.png',
  },
}

export function getChain(chainId: number): FrontendChainConfig {
  return (
    FRONTEND_CHAINS[chainId] ?? {
      chainId,
      name: `Chain ${chainId}`,
      ticker: `${chainId}`,
      blockExplorerUrl: 'https://basescan.org',
      accentColor: '#6b7280',
    }
  )
}

/** Build a transaction explorer URL for any supported chain. */
export function txUrl(chainId: number, txHash: string): string {
  return `${getChain(chainId).blockExplorerUrl}/tx/${txHash}`
}

/** Build an address explorer URL for any supported chain. */
export function addressUrl(chainId: number, address: string): string {
  return `${getChain(chainId).blockExplorerUrl}/address/${address}`
}
