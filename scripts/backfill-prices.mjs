/**
 * Backfills historical daily prices for all tokens with sparse coverage.
 * Fetches from CoinGecko free API then pushes directly to D1 via REST.
 *
 * Usage: node scripts/backfill-prices.mjs
 *
 * CoinGecko free tier limits:
 *   - /coins/{platform}/contract/{address}  → lookup coin_id by contract address
 *   - /coins/{id}/market_chart?days=365     → 366 daily price points (max on free)
 *   - Rate limit: ~30 req/min → use 2200ms delay between calls
 */

import { readFileSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const env = Object.fromEntries(
  readFileSync(resolve(__dirname, '../.env'), 'utf8')
    .split('\n')
    .filter(l => l.includes('=') && !l.startsWith('#'))
    .map(l => { const i = l.indexOf('='); return [l.slice(0,i).trim(), l.slice(i+1).trim()] })
)

const CF_TOKEN = env.CLOUDFLARE_TOKEN
const CF_ACCOUNT = env.CLOUDFLARE_ACCOUNT_ID
const PRICE_DB_ID = 'ebfd3512-1025-4850-8749-6d18394439f0'
const CG_API_KEY = env.COINGECKO_API_KEY
const CG_BASE = 'https://pro-api.coingecko.com/api/v3'
const CG_HEADERS = { 'x-cg-pro-api-key': CG_API_KEY, Accept: 'application/json' }

const MAX_ROWS = 9999    // reprocess all tokens — INSERT OR IGNORE skips existing rows
const CG_DELAY_MS = 2200 // ~27 req/min, well under 30/min free limit

// Known address → CoinGecko coin_id overrides (avoid lookup call for these)
const KNOWN_IDS = {
  '0x0000000000000000000000000000000000000000': 'ethereum',   // ETH (native)
  '0x4200000000000000000000000000000000000006': 'ethereum',   // WETH on Base
  '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': 'usd-coin',  // USDC
  '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf': 'coinbase-wrapped-btc', // cbBTC
  '0x940181a94a35a4569e4529a3cdfb74e38fd98631': 'aerodrome-finance',    // AERO
  '0x532f27101965dd16442e59d40670faf5ebb142e4': 'brett-based',          // BRETT
  '0x236aa50979d5f3de3bd1eeb40e81137f22ab794b': 'toshi',               // TOSHI
  '0x4ed4e862860bed51a9570b96d89af5e1b0efefed': 'degen-base',          // DEGEN
  '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': 'usd-coin',            // USDC
}

// Stablecoin symbols to skip (price is always $1)
const STABLE_SYMBOLS = new Set(['usdc', 'usdt', 'dai', 'usdc.e', 'susd', 'lusd', 'eurc'])

async function d1Query(sql) {
  const r = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT}/d1/database/${PRICE_DB_ID}/query`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${CF_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql }),
    }
  )
  const j = await r.json()
  if (!j.success) throw new Error(JSON.stringify(j.errors))
  return j.result[0]
}

/**
 * Inserts a chunk of price rows using a single multi-value INSERT OR IGNORE.
 * D1 REST /query only accepts one statement per call, so we build one big
 * parameterized INSERT instead of batching separate statements.
 * chunk = [[price_symbol, date, price], ...]
 */
async function d1InsertChunk(priceSymbol, chunk) {
  const placeholders = chunk.map(() => '(?, ?, ?)').join(', ')
  const params = chunk.flatMap(([date, price]) => [priceSymbol, date, price])
  const sql = `INSERT OR IGNORE INTO token_prices (token_symbol, price_date, price_usd) VALUES ${placeholders}`
  const r = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT}/d1/database/${PRICE_DB_ID}/query`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${CF_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql, params }),
    }
  )
  const j = await r.json()
  if (!j.success) throw new Error(JSON.stringify(j.errors))
  return j.result[0]?.meta?.changes ?? 0
}

/**
 * Look up CoinGecko coin_id from a contract address on Base.
 * Returns null if not found (e.g. meme token not in CG).
 */
async function lookupCoinId(address) {
  const lower = address.toLowerCase()
  if (KNOWN_IDS[lower]) return KNOWN_IDS[lower]

  const url = `${CG_BASE}/coins/base/contract/${lower}`
  const r = await fetch(url, { headers: CG_HEADERS })

  if (r.status === 404) return null
  if (!r.ok) {
    const text = await r.text()
    throw new Error(`CoinGecko contract lookup HTTP ${r.status}: ${text.slice(0, 200)}`)
  }

  const j = await r.json()
  return j?.id ?? null
}

/**
 * Fetch up to 365 daily prices for a CoinGecko coin_id.
 * Returns Map<ISO date, price_usd>.
 */
async function fetchMarketChart(coinId) {
  const url = `${CG_BASE}/coins/${coinId}/market_chart?vs_currency=usd&days=max&interval=daily`
  const r = await fetch(url, { headers: CG_HEADERS })

  if (!r.ok) {
    const text = await r.text()
    throw new Error(`CoinGecko market_chart HTTP ${r.status}: ${text.slice(0, 200)}`)
  }

  const j = await r.json()
  const prices = j?.prices  // [[timestamp_ms, price], ...]
  if (!Array.isArray(prices)) return new Map()

  const result = new Map()
  for (const [tsMs, price] of prices) {
    if (!price || price <= 0) continue
    result.set(new Date(tsMs).toISOString().slice(0, 10), price)
  }
  return result
}

async function sleep(ms) { return new Promise(r => setTimeout(r, ms)) }

// ── Main ──────────────────────────────────────────────────────────────────────

const { results: tokens } = await d1Query(`
  SELECT am.price_symbol, am.token_address, COUNT(tp.price_date) as row_count
  FROM asset_metadata am
  LEFT JOIN token_prices tp ON tp.token_symbol = am.price_symbol
  WHERE am.chain_id = 8453 AND am.is_stablecoin = 0 AND am.is_spam = 0
    AND am.token_address IS NOT NULL
  GROUP BY am.price_symbol, am.token_address
  HAVING row_count < ${MAX_ROWS}
  ORDER BY row_count ASC
`)

console.log(`Found ${tokens.length} tokens needing backfill\n`)

let totalInserted = 0
let skipped = 0

for (const { price_symbol, token_address, row_count } of tokens) {
  if (STABLE_SYMBOLS.has(price_symbol.toLowerCase())) {
    console.log(`[${price_symbol}] stable — skip`)
    skipped++
    continue
  }

  console.log(`[${price_symbol}] ${row_count} rows → looking up CoinGecko ID...`)

  // Step 1: resolve coin_id from contract address
  let coinId
  try {
    coinId = await lookupCoinId(token_address)
    await sleep(CG_DELAY_MS)
  } catch (err) {
    console.error(`  ✗ lookup failed: ${err.message}`)
    await sleep(CG_DELAY_MS)
    continue
  }

  if (!coinId) {
    console.log(`  ✗ not found on CoinGecko`)
    continue
  }

  console.log(`  → coin_id: ${coinId}, fetching market chart...`)

  // Step 2: fetch 365-day price history
  let prices
  try {
    prices = await fetchMarketChart(coinId)
    await sleep(CG_DELAY_MS)
  } catch (err) {
    console.error(`  ✗ market_chart failed: ${err.message}`)
    await sleep(CG_DELAY_MS)
    continue
  }

  if (prices.size === 0) {
    console.log(`  ✗ no price data`)
    continue
  }

  // Step 3: batch-insert into D1 using multi-value INSERT (30 rows per statement)
  const entries = [...prices.entries()]
  const CHUNK = 25  // D1 SQL variable limit ~100; 25 rows × 3 params = 75 vars
  let inserted = 0

  for (let i = 0; i < entries.length; i += CHUNK) {
    const chunk = entries.slice(i, i + CHUNK)
    inserted += await d1InsertChunk(price_symbol, chunk)
  }

  totalInserted += inserted
  console.log(`  ✓ ${prices.size} days → ${inserted} new rows inserted`)
}

console.log(`\nDone. ${tokens.length - skipped} tokens processed, ${skipped} skipped (stable). Total rows inserted: ${totalInserted}`)
