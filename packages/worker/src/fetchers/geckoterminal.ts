/**
 * GeckoTerminal free API — daily OHLCV for a single token on Base.
 * Endpoint: GET /api/v2/networks/base/tokens/{address}/ohlcv/day
 * - Up to 1000 candles per request (covers ~2.7 years)
 * - No API key required
 * - Rate limit: 30 req/min
 *
 * Used to backfill historical daily prices for tokens added to the registry
 * after they were already acquired (so cost basis can be reconstructed).
 */

const BASE_URL = 'https://api.geckoterminal.com'

interface OhlcvResponse {
  data: {
    attributes: {
      ohlcv_list: [number, number, number, number, number, number][] // [ts, o, h, l, c, vol]
    }
  }
}

/**
 * Fetches up to `limit` daily closing prices for a token address on Base.
 * Returns a map of ISO date string → closing price USD.
 */
export async function fetchGeckoTerminalOhlcv(
  tokenAddress: string,
  limit = 1000,
): Promise<Map<string, number>> {
  const url = `${BASE_URL}/api/v2/networks/base/tokens/${tokenAddress.toLowerCase()}/ohlcv/day?limit=${limit}&currency=usd`

  const res = await fetch(url, {
    headers: { Accept: 'application/json;version=20230302' },
  })

  if (!res.ok) {
    throw new Error(`geckoterminal ohlcv: HTTP ${res.status} for ${tokenAddress}`)
  }

  const json = (await res.json()) as OhlcvResponse
  const candles = json?.data?.attributes?.ohlcv_list
  if (!Array.isArray(candles)) return new Map()

  const result = new Map<string, number>()
  for (const [ts, , , , close] of candles) {
    if (!close || close <= 0) continue
    const date = new Date(ts * 1000).toISOString().slice(0, 10)
    result.set(date, close)
  }
  return result
}
