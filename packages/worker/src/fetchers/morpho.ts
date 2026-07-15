import type { Position } from '../types'

const MORPHO_API = 'https://blue-api.morpho.org/graphql'

const USER_POSITIONS_QUERY = `
  query UserPositions($address: String!) {
    userByAddress(address: $address) {
      positions {
        market {
          uniqueKey
          loanAsset { symbol }
          collateralAsset { symbol }
        }
        borrowAssets
        collateral
        healthFactor
      }
    }
  }
`

interface MorphoMarket {
  uniqueKey: string
  loanAsset: { symbol: string }
  collateralAsset: { symbol: string }
}

interface MorphoPositionRaw {
  market: MorphoMarket
  borrowAssets: string
  collateral: string
  healthFactor: string | null
}

/**
 * Fetch all open Morpho Blue positions for a wallet on Base.
 * Uses the public Morpho GraphQL API — no API key required.
 * Returns one Position per market that has an active borrow.
 */
export async function getMorphoPositions(walletAddress: string): Promise<Position[]> {
  const res = await fetch(MORPHO_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: USER_POSITIONS_QUERY,
      variables: { address: walletAddress.toLowerCase() },
    }),
  })

  if (!res.ok) throw new Error(`Morpho API error: ${res.status}`)

  const json = (await res.json()) as {
    data?: { userByAddress?: { positions?: MorphoPositionRaw[] } }
    errors?: { message: string }[]
  }

  if (json.errors?.length) throw new Error(`Morpho GraphQL: ${json.errors[0].message}`)

  const positions = json.data?.userByAddress?.positions ?? []

  return positions
    .map((pos): Position => ({
      protocol: 'morpho',
      healthFactor: pos.healthFactor ? parseFloat(pos.healthFactor) : 999,
      collateralUsd: null,
      debtUsd: null,
      hasPosition: parseFloat(pos.borrowAssets) > 0,
      label: `${pos.market.collateralAsset.symbol}/${pos.market.loanAsset.symbol} (${pos.market.uniqueKey.slice(0, 8)})`,
    }))
    .filter((p) => p.hasPosition)
}
