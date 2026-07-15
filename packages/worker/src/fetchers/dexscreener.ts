const BASE_URL = 'https://api.dexscreener.com'
const CHUNK_SIZE = 30

export interface DexScreenerPair {
  priceUsd: string | null
  priceNative: string
  liquidity?: { usd: number | null }
  volume?: { h24: number }
  priceChange?: { h24: number }
  baseToken: { address: string; symbol: string; name: string }
  quoteToken: { address: string; symbol: string; name: string }
  dexId: string
  pairAddress: string
}

/**
 * Fetches current USD prices for token contract addresses from DexScreener.
 * Endpoint: GET /tokens/v1/{networkSlug}/{addresses} — up to 30 per call, 60 req/min, no auth.
 * Returns the highest-liquidity pair price for each address.
 *
 * @param addresses  Contract addresses to price.
 * @param networkSlug  DexScreener network identifier (e.g. "base", "ethereum", "arbitrum").
 */
export async function fetchDexScreenerPrices(
  addresses: string[],
  networkSlug: string = 'base',
): Promise<Map<string, number>> {
  const result = new Map<string, number>()
  if (addresses.length === 0) return result

  for (let i = 0; i < addresses.length; i += CHUNK_SIZE) {
    const chunk = addresses.slice(i, i + CHUNK_SIZE)
    const url = `${BASE_URL}/tokens/v1/${networkSlug}/${chunk.join(',')}`

    let res: Response
    try {
      res = await fetch(url, { headers: { Accept: 'application/json' } })
    } catch (err) {
      console.error(`dexscreener[${networkSlug}]: fetch failed for chunk ${i / CHUNK_SIZE}:`, err)
      continue
    }

    if (!res.ok) {
      console.error(`dexscreener[${networkSlug}]: HTTP ${res.status} for chunk ${i / CHUNK_SIZE}`)
      continue
    }

    const pairs = (await res.json()) as DexScreenerPair[]
    if (!Array.isArray(pairs)) continue

    // Group by baseToken address, pick the pair with highest USD liquidity
    const bestByAddress = new Map<string, { price: number; liquidity: number }>()
    for (const pair of pairs) {
      const price = pair.priceUsd ? parseFloat(pair.priceUsd) : NaN
      if (!Number.isFinite(price) || price <= 0) continue

      const addr = pair.baseToken.address.toLowerCase()
      const liq = pair.liquidity?.usd ?? 0
      const existing = bestByAddress.get(addr)
      if (!existing || liq > existing.liquidity) {
        bestByAddress.set(addr, { price, liquidity: liq })
      }
    }

    for (const [addr, { price }] of bestByAddress) {
      result.set(addr, price)
    }
  }

  return result
}

/**
 * Fetches 24h price history buckets for a single token address.
 * Endpoint: GET /token-pairs/v1/{networkSlug}/{address} — returns pairs with 24h OHLCV.
 * Used to fill daily token_prices for the last N days from the best-liquidity pair.
 *
 * @param address  Token contract address.
 * @param networkSlug  DexScreener network identifier (e.g. "base", "ethereum", "arbitrum").
 */
export async function fetchDexScreenerPairsForToken(
  address: string,
  networkSlug: string = 'base',
): Promise<DexScreenerPair[]> {
  const url = `${BASE_URL}/token-pairs/v1/${networkSlug}/${address.toLowerCase()}`
  const res = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!res.ok) throw new Error(`dexscreener token-pairs[${networkSlug}]: HTTP ${res.status} for ${address}`)
  const data = (await res.json()) as DexScreenerPair[]
  return Array.isArray(data) ? data : []
}
