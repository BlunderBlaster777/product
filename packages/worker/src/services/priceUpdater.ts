import { fetchDexScreenerPrices } from '../fetchers/dexscreener'
import { recordDailyPortfolioSnapshots } from '../lib/portfolio'
import { refreshAllLiquidityPositions } from './liquidityTracker'
import { ACTIVE_CHAINS } from '../lib/chains'
import type { Env } from '../types'

// Currently only Base (8453) is active. When adding a new chain, set active: true
// in chains.ts — the price updater will automatically pick it up.
const ACTIVE_CHAIN_IDS = ACTIVE_CHAINS.map((c) => c.chainId)

/**
 * Runs once daily at 00:10 UTC (see wrangler.toml [triggers]).
 *
 * D1 ops budget (well within free tier 5M reads / 100K writes/day):
 *   Reads:  ~200 rows from asset_metadata + positions + price lookups
 *   Writes: ~100 token_prices upserts + ~N position updates (N = active positions)
 *
 * Replaces CoinGecko Pro (paid) + Infura RPC with DexScreener free API:
 *   GET /tokens/v1/base/{addresses} — 30 addresses/call, 60 req/min, no auth.
 */
export async function updateDailyPrices(env: Env): Promise<void> {
  const today = new Date().toISOString().slice(0, 10)

  // Build placeholders for the active chain IDs
  const chainPlaceholders = ACTIVE_CHAIN_IDS.map(() => '?').join(',')

  // Read all token addresses we want to price from asset_metadata.
  // Filters out stablecoins (priced at $1 below) and spam.
  const { results: metaRows } = await env.PRICE_DB.prepare(
    `SELECT token_address, price_symbol, is_stablecoin, chain_id
     FROM asset_metadata
     WHERE chain_id IN (${chainPlaceholders}) AND is_spam = 0 AND token_address IS NOT NULL`,
  ).bind(...ACTIVE_CHAIN_IDS).all<{ token_address: string; price_symbol: string | null; is_stablecoin: number; chain_id: number }>()

  const statements: D1PreparedStatement[] = []

  // Stablecoins: write $1.00 without an API call
  const stableSymbols = new Set<string>()
  for (const row of metaRows) {
    if (row.is_stablecoin && row.price_symbol) {
      stableSymbols.add(row.price_symbol)
      statements.push(
        env.PRICE_DB.prepare(
          'INSERT OR REPLACE INTO token_prices (token_symbol, price_date, price_usd) VALUES (?, ?, ?)',
        ).bind(row.price_symbol, today, 1.0),
      )
    }
  }

  // Non-stablecoin token addresses to price via DexScreener — grouped by chain
  const priceable = metaRows.filter((r) => !r.is_stablecoin && r.token_address)

  // Group by chain_id so we use the correct DexScreener network slug per chain
  const byChain = new Map<number, string[]>()
  for (const row of priceable) {
    const list = byChain.get(row.chain_id) ?? []
    list.push(row.token_address.toLowerCase())
    byChain.set(row.chain_id, list)
  }

  const priceMap = new Map<string, number>()
  for (const [chainId, addresses] of byChain) {
    const chainCfg = ACTIVE_CHAINS.find((c) => c.chainId === chainId)
    if (!chainCfg) continue
    try {
      console.log(`priceUpdater[${chainCfg.name}]: fetching DexScreener prices for ${addresses.length} tokens`)
      const chainPrices = await fetchDexScreenerPrices(addresses, chainCfg.dexScreenerSlug)
      console.log(`priceUpdater[${chainCfg.name}]: DexScreener returned ${chainPrices.size} prices`)
      for (const [addr, price] of chainPrices) priceMap.set(addr, price)
    } catch (err) {
      console.error(`priceUpdater[${chainCfg.name}]: DexScreener fetch threw:`, err)
    }
  }

  // Also price using the tokens table's symbol → address mapping for backward compat
  // (token_prices is keyed by price_symbol from asset_metadata, not address)
  const { results: tokenRows } = await env.PRICE_DB.prepare(
    'SELECT symbol, base_address FROM tokens WHERE base_address IS NOT NULL',
  ).all<{ symbol: string; base_address: string }>()

  // Build a map from address → price_symbol for all known tokens
  const addressToPriceSymbol = new Map<string, string>()
  for (const row of tokenRows) {
    addressToPriceSymbol.set(row.base_address.toLowerCase(), row.symbol)
  }
  // Also fill from asset_metadata (price_symbol is the canonical lookup key)
  for (const row of metaRows) {
    if (row.price_symbol && row.token_address) {
      addressToPriceSymbol.set(row.token_address.toLowerCase(), row.price_symbol)
    }
  }

  const priced: string[] = []
  const missing: string[] = []
  const seen = new Set<string>() // deduplicate price_symbol entries

  for (const [address, price] of priceMap) {
    const symbol = addressToPriceSymbol.get(address)
    if (!symbol) continue
    if (seen.has(symbol)) continue
    seen.add(symbol)

    priced.push(symbol)
    statements.push(
      env.PRICE_DB.prepare(
        'INSERT OR REPLACE INTO token_prices (token_symbol, price_date, price_usd) VALUES (?, ?, ?)',
      ).bind(symbol, today, price),
    )
  }

  // Log what's missing (for operator awareness, not fatal)
  for (const row of priceable) {
    const symbol = row.price_symbol ?? addressToPriceSymbol.get(row.token_address.toLowerCase())
    if (symbol && !seen.has(symbol) && !stableSymbols.has(symbol)) {
      missing.push(`${symbol}(${row.token_address.slice(0, 10)})`)
    }
  }

  if (missing.length > 0) {
    console.error(`priceUpdater: no DexScreener price for ${missing.length} tokens — ${missing.join(', ')}`)
  }
  console.log(`priceUpdater: writing ${statements.length} price rows (${priced.length} from DexScreener, ${stableSymbols.size} stablecoins)`)

  // Batch writes — 80 per batch to stay comfortably inside D1 batch limits
  const BATCH_CHUNK = 80
  for (let i = 0; i < statements.length; i += BATCH_CHUNK) {
    await env.PRICE_DB.batch(statements.slice(i, i + BATCH_CHUNK))
  }

  await repriceAllPositions(env)
  await refreshAllLiquidityPositions(env)
  await recordDailyPortfolioSnapshots(env)
}

interface PositionRow {
  wallet_address: string
  chain_id: number
  token_address: string
  token_symbol: string
  quantity: number
  cost_basis_total_usd: number | null
}

/**
 * Updates wallet_token_positions.last_price_usd from the latest token_prices row.
 * Runs once per daily cron, so a wallet holding tokens without activity still
 * shows a current price on the dashboard.
 */
async function repriceAllPositions(env: Env): Promise<void> {
  const { results: positions } = await env.DB.prepare(
    `SELECT wallet_address, chain_id, token_address, token_symbol, quantity, cost_basis_total_usd
     FROM wallet_token_positions WHERE token_symbol IS NOT NULL AND quantity > 0`,
  ).all<PositionRow>()

  if (positions.length === 0) return

  const symbols = Array.from(new Set(positions.map((p) => p.token_symbol)))
  const placeholders = symbols.map(() => '?').join(',')
  const { results: priceRows } = await env.PRICE_DB.prepare(
    `SELECT token_symbol, price_usd FROM token_prices
     WHERE token_symbol IN (${placeholders}) ORDER BY token_symbol, price_date ASC`,
  )
    .bind(...symbols)
    .all<{ token_symbol: string; price_usd: number }>()

  const latestPriceBySymbol = new Map<string, number>()
  for (const row of priceRows) latestPriceBySymbol.set(row.token_symbol, row.price_usd)

  const now = Math.floor(Date.now() / 1000)
  const statements: D1PreparedStatement[] = []
  for (const p of positions) {
    const price = latestPriceBySymbol.get(p.token_symbol)
    if (price == null) continue
    const unrealizedPnl = p.cost_basis_total_usd != null ? p.quantity * price - p.cost_basis_total_usd : null
    statements.push(
      env.DB.prepare(
        `UPDATE wallet_token_positions SET last_price_usd = ?, unrealized_pnl_usd = ?, last_priced_at = ?, updated_at = ?
         WHERE wallet_address = ? AND chain_id = ? AND token_address = ?`,
      ).bind(price, unrealizedPnl, now, now, p.wallet_address, p.chain_id, p.token_address),
    )
  }

  const REPRICE_CHUNK = 80
  for (let i = 0; i < statements.length; i += REPRICE_CHUNK) {
    await env.DB.batch(statements.slice(i, i + REPRICE_CHUNK))
  }
}
