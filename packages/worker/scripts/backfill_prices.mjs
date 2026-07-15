/**
 * backfill_prices.mjs
 *
 * Fills token_prices with daily close prices from GeckoTerminal OHLCV (free, no key).
 * Run AFTER seed_tokens.mjs.
 *
 *   node packages/worker/scripts/backfill_prices.mjs
 *
 * Per token:
 *   1. Find its highest-liquidity pool via /networks/base/tokens/{addr}/pools.
 *   2. Fetch daily OHLCV: /networks/base/pools/{pool}/ohlcv/day?limit=365
 *   3. Page backwards with before_timestamp until EARLIEST_DATE or no more data.
 *   4. INSERT OR IGNORE close prices into token_prices.
 *
 * Stablecoins skip the pool lookup — $1.00 written for every missing day.
 *
 * Rate limits: GT free tier 30 req/min. We sleep 2.5s between calls.
 * D1 ops: ~36K writes total (once-off). Well within 100K/day free limit.
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT     = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const ENV_PATH = path.join(ROOT, '.env')

// ── Config ────────────────────────────────────────────────────────────────────

const PRICE_DB_ID   = 'ebfd3512-1025-4850-8749-6d18394439f0'
const CHAIN_ID      = 8453
const EARLIEST_DATE = '2023-01-01'
const EARLIEST_TS   = Math.floor(new Date(EARLIEST_DATE).getTime() / 1000)
const STABLE_FROM   = '2023-01-01'

// D1 SQLite caps SQL variables at ~100 per statement; 3 params per row → 30 rows max
const INSERT_BATCH  = 30

// ── Env ───────────────────────────────────────────────────────────────────────

function loadEnv() {
  try {
    const text = readFileSync(ENV_PATH, 'utf8')
    const env = {}
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const idx = trimmed.indexOf('=')
      if (idx === -1) continue
      const key = trimmed.slice(0, idx).trim()
      let val = trimmed.slice(idx + 1).trim()
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1)
      env[key] = val
    }
    return env
  } catch { return {} }
}

const fileEnv = loadEnv()
const CF_TOKEN = process.env.CLOUDFLARE_API_TOKEN ?? process.env.CLOUDFLARE_TOKEN ?? fileEnv.CLOUDFLARE_API_TOKEN ?? fileEnv.CLOUDFLARE_TOKEN
const CF_ACCT  = process.env.CLOUDFLARE_ACCOUNT_ID ?? fileEnv.CLOUDFLARE_ACCOUNT_ID

if (!CF_TOKEN || !CF_ACCT) {
  console.error('Missing CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID')
  process.exit(1)
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function sleep(ms) { return new Promise(r => setTimeout(r, ms)) }

function tsToDate(unixSeconds) {
  return new Date(unixSeconds * 1000).toISOString().slice(0, 10)
}

function dateRange(fromDate, toDate) {
  const dates = []
  const cur = new Date(fromDate)
  const end = new Date(toDate)
  while (cur <= end) {
    dates.push(cur.toISOString().slice(0, 10))
    cur.setDate(cur.getDate() + 1)
  }
  return dates
}

// ── D1 ────────────────────────────────────────────────────────────────────────

async function d1Query(sql, params = []) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${CF_ACCT}/d1/database/${PRICE_DB_ID}/query`
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${CF_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql, params }),
  })
  const json = await res.json()
  if (!json.success) throw new Error(`D1 error: ${JSON.stringify(json.errors)}`)
  return json.result?.[0]?.results ?? []
}

// Insert rows in batches of INSERT_BATCH (≤ 30 rows / ≤ 90 params per statement)
async function d1BatchInsert(rows) {
  let written = 0
  for (let i = 0; i < rows.length; i += INSERT_BATCH) {
    const chunk = rows.slice(i, i + INSERT_BATCH)
    const placeholders = chunk.map(() => '(?,?,?)').join(',')
    const params = chunk.flatMap(r => [r.symbol, r.date, r.price])
    await d1Query(
      `INSERT OR IGNORE INTO token_prices (token_symbol, price_date, price_usd) VALUES ${placeholders}`,
      params,
    )
    written += chunk.length
    if (i + INSERT_BATCH < rows.length) await sleep(100)
  }
  return written
}

// ── GeckoTerminal ─────────────────────────────────────────────────────────────

const GT = 'https://api.geckoterminal.com/api/v2'
const GT_HEADERS = { Accept: 'application/json;version=20230302' }

async function gtGet(path) {
  const res = await fetch(`${GT}${path}`, { headers: GT_HEADERS })
  if (res.status === 429) {
    process.stdout.write(' [rate limited, waiting 15s] ')
    await sleep(15_000)
    return gtGet(path)
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`GT ${res.status}: ${body.slice(0, 120)}`)
  }
  return res.json()
}

// Find the pool address with the highest reserve_in_usd for a token
async function getBestPool(tokenAddress) {
  const data = await gtGet(`/networks/base/tokens/${tokenAddress}/pools?page=1`)
  const pools = data.data ?? []
  if (pools.length === 0) return null

  let best = null
  let bestTvl = -1
  for (const pool of pools) {
    const tvl = parseFloat(pool.attributes?.reserve_in_usd ?? '0')
    if (tvl > bestTvl) { bestTvl = tvl; best = pool.attributes?.address }
  }
  return best
}

// Fetch all daily OHLCV candles for a pool going back to EARLIEST_TS
async function fetchOhlcv(poolAddress) {
  const rows = []
  let beforeTs = null

  for (let page = 1; page <= 5; page++) {
    const qs = beforeTs
      ? `?limit=365&currency=usd&token=base&before_timestamp=${beforeTs}`
      : '?limit=365&currency=usd&token=base'

    let data
    try {
      data = await gtGet(`/networks/base/pools/${poolAddress}/ohlcv/day${qs}`)
    } catch (err) {
      process.stdout.write(` [OHLCV fail p${page}: ${err.message.slice(0, 60)}] `)
      break
    }

    const candles = data.data?.attributes?.ohlcv_list ?? []
    if (candles.length === 0) break

    for (const [ts, , , , close] of candles) {
      if (ts < EARLIEST_TS || close == null || close <= 0) continue
      rows.push({ date: tsToDate(ts), price: close })
    }

    const oldestTs = candles[candles.length - 1]?.[0] ?? 0
    if (oldestTs <= EARLIEST_TS || candles.length < 365) break

    beforeTs = oldestTs - 1
    await sleep(2500)
  }

  return rows
}

// ── Main ──────────────────────────────────────────────────────────────────────

const metaRows = await d1Query(
  `SELECT token_address, price_symbol, is_stablecoin FROM asset_metadata WHERE chain_id = ${CHAIN_ID} AND is_spam = 0`,
)
console.log(`Found ${metaRows.length} tokens in asset_metadata.\n`)

const existingRows = await d1Query('SELECT token_symbol, price_date FROM token_prices')
const existing = new Set(existingRows.map(r => `${r.token_symbol}|${r.price_date}`))
console.log(`${existing.size} rows already in token_prices (will skip).\n`)

const today = new Date().toISOString().slice(0, 10)
let totalWritten = 0

for (let i = 0; i < metaRows.length; i++) {
  const { token_address, price_symbol, is_stablecoin } = metaRows[i]
  const symbol = price_symbol ?? token_address?.slice(2, 8) ?? '?'

  process.stdout.write(`[${i + 1}/${metaRows.length}] ${symbol.padEnd(12)} `)

  // ── Stablecoins ──
  if (is_stablecoin) {
    const newRows = dateRange(STABLE_FROM, today)
      .filter(d => !existing.has(`${symbol}|${d}`))
      .map(d => ({ symbol, date: d, price: 1.0 }))

    if (newRows.length === 0) {
      console.log('(stable) already complete')
    } else {
      const n = await d1BatchInsert(newRows)
      totalWritten += n
      console.log(`(stable) → ${n} rows written`)
    }
    continue
  }

  if (!token_address) {
    console.log('no address')
    continue
  }

  // ── Find best pool ──
  let poolAddress
  try {
    poolAddress = await getBestPool(token_address)
    await sleep(2500)
  } catch (err) {
    console.log(`no pool (${err.message.slice(0, 60)})`)
    continue
  }

  if (!poolAddress) {
    console.log('no pools found')
    continue
  }

  // ── Fetch OHLCV ──
  let ohlcv
  try {
    ohlcv = await fetchOhlcv(poolAddress)
    await sleep(2500)
  } catch (err) {
    console.log(`OHLCV error: ${err.message.slice(0, 60)}`)
    continue
  }

  if (ohlcv.length === 0) {
    console.log('no OHLCV data')
    continue
  }

  const newRows = ohlcv.filter(r => !existing.has(`${symbol}|${r.date}`)).map(r => ({ symbol, date: r.date, price: r.price }))

  if (newRows.length === 0) {
    console.log(`up to date (${ohlcv.length} candles, all cached)`)
    continue
  }

  const n = await d1BatchInsert(newRows)
  totalWritten += n
  for (const r of newRows) existing.add(`${symbol}|${r.date}`)
  console.log(`→ ${n} rows written (${ohlcv.length} candles, ${ohlcv.length - newRows.length} already existed)`)
}

console.log(`\nBackfill complete. Total new rows written: ${totalWritten}`)
console.log(`Run POST /api/cron/run to write today's live prices and reprice positions.`)
