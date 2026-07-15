/**
 * seed_tokens.mjs
 *
 * Discovers the top Base-chain tokens by pool TVL via GeckoTerminal (free, no key)
 * and seeds both PRICE_DB tables:
 *   - asset_metadata (chain_id, token_address, symbol, name, decimals, logo_url, ...)
 *   - tokens         (symbol, name, canonical_symbol, source, source_ref, base_address)
 *
 * Run: node packages/worker/scripts/seed_tokens.mjs
 *
 * Strategy:
 *   1. Pull pages of trending Base pools → extract unique token addresses from relationships.
 *   2. Batch-fetch token details (/networks/base/tokens/multi) for each address.
 *   3. Filter by MIN_TVL_USD and deduplicate.
 *   4. Write to D1 via Cloudflare REST API.
 *
 * GeckoTerminal free tier: 30 req/min. We sleep 2.2s between calls.
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT     = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const ENV_PATH = path.join(ROOT, '.env')

// ── Config ────────────────────────────────────────────────────────────────────

const PRICE_DB_ID = 'ebfd3512-1025-4850-8749-6d18394439f0'
const CHAIN_ID    = 8453
const POOL_PAGES  = 10        // 20 pools/page → up to 200 pools = 400 token addresses
const MIN_TVL_USD = 50_000    // filter very low-liquidity pools

// Well-known stablecoin addresses on Base (lowercase)
const STABLECOINS = new Set([
  '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', // USDC
  '0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca', // USDbC
  '0x50c5725949a6f0c72e6c4a641f24049a917db0cb', // DAI
  '0x4a3a6dd60a34bb2aba60d73b4c88b07c0b7fbbf6', // USDT (Base)
])

// Tokens to always seed regardless of TVL filter, with canonical symbol overrides
// [address]: [symbol, name, canonicalSymbol, isStablecoin]
const ALWAYS_INCLUDE = {
  '0x4200000000000000000000000000000000000006': ['weth',   'Wrapped Ether',           'eth',   0],
  '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': ['usdc',   'USD Coin',                'usd',   1],
  '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf': ['cbbtc',  'Coinbase Wrapped BTC',    'btc',   0],
  '0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec22': ['cbeth',  'Coinbase Wrapped ETH',    'eth',   0],
  '0x940181a94a35a4569e4529a3cdfb74e38fd98631': ['aero',   'Aerodrome Finance',       'aero',  0],
  '0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca': ['usdbc',  'USD Base Coin',           'usd',   1],
  '0x50c5725949a6f0c72e6c4a641f24049a917db0cb': ['dai',    'Dai Stablecoin',          'usd',   1],
  '0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42': ['eurc',   'Euro Coin',               'eurc',  0],
  '0xfde4c96c8593536e31f229ea8f37b2ada2699bb2': ['virtual','Virtuals Protocol',        'virtual', 0],
  '0x4f9fd6be4a90f2620860d680c0d4d5fb53d1a825': ['aixbt',  'aixbt by Virtuals',       'aixbt', 0],
  '0x0b3e328455c4059eeb9e3f84b5543f74e24e7e1b': ['virtual','Virtuals Protocol',        'virtual', 0],
}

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
  console.error('Missing CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID — set them in .env or environment')
  process.exit(1)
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

// ── GeckoTerminal ─────────────────────────────────────────────────────────────

const GT = 'https://api.geckoterminal.com/api/v2'
const GT_HEADERS = { Accept: 'application/json;version=20230302' }

function sleep(ms) { return new Promise(r => setTimeout(r, ms)) }

async function gtGet(path) {
  const res = await fetch(`${GT}${path}`, { headers: GT_HEADERS })
  if (res.status === 429) {
    console.warn('  Rate limited — waiting 15s...')
    await sleep(15_000)
    return gtGet(path)
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`GT ${res.status} ${path}: ${body.slice(0, 120)}`)
  }
  return res.json()
}

// Fetch token details for up to 30 addresses at once
async function fetchTokenDetails(addresses) {
  // GeckoTerminal multi-token endpoint: /networks/base/tokens/multi/{addresses}
  const chunk = addresses.slice(0, 30).join(',')
  const data = await gtGet(`/networks/base/tokens/multi/${chunk}`)
  return data.data ?? []
}

// ── Discovery ─────────────────────────────────────────────────────────────────

async function discoverTokenAddresses() {
  const addresses = new Set()  // address → tvl (for filtering later)
  const addressTvl = new Map()

  console.log(`Fetching ${POOL_PAGES} pages of trending Base pools...`)

  for (let page = 1; page <= POOL_PAGES; page++) {
    let data
    try {
      data = await gtGet(`/networks/base/trending_pools?page=${page}`)
    } catch (err) {
      console.warn(`  Page ${page} failed: ${err.message}`)
      await sleep(3000)
      continue
    }

    const pools = data.data ?? []
    for (const pool of pools) {
      const tvl = parseFloat(pool.attributes?.reserve_in_usd ?? '0')
      if (tvl < MIN_TVL_USD) continue

      // Extract token addresses from relationships
      const baseId  = pool.relationships?.base_token?.data?.id  // format: "base_0x..."
      const quoteId = pool.relationships?.quote_token?.data?.id

      for (const id of [baseId, quoteId]) {
        if (!id) continue
        // Strip the "base_" prefix
        const addr = id.replace(/^base_/i, '').toLowerCase()
        if (!addr.startsWith('0x')) continue
        addresses.add(addr)
        if (!addressTvl.has(addr) || tvl > addressTvl.get(addr)) {
          addressTvl.set(addr, tvl)
        }
      }
    }

    console.log(`  Page ${page}: ${pools.length} pools → ${addresses.size} unique addresses so far`)
    if (page < POOL_PAGES) await sleep(2200)
  }

  // Always include the pinned list
  for (const addr of Object.keys(ALWAYS_INCLUDE)) {
    addresses.add(addr.toLowerCase())
    if (!addressTvl.has(addr.toLowerCase())) addressTvl.set(addr.toLowerCase(), Infinity)
  }

  return { addresses: [...addresses], addressTvl }
}

async function fetchAllTokenDetails(addresses) {
  const tokens = new Map()
  const CHUNK = 30
  console.log(`\nFetching token details for ${addresses.length} addresses...`)

  for (let i = 0; i < addresses.length; i += CHUNK) {
    const chunk = addresses.slice(i, i + CHUNK)
    let items
    try {
      items = await fetchTokenDetails(chunk)
    } catch (err) {
      console.warn(`  Chunk ${Math.floor(i / CHUNK) + 1} failed: ${err.message}`)
      await sleep(3000)
      continue
    }

    for (const item of items) {
      const addr = item.attributes?.address?.toLowerCase()
      if (!addr) continue

      const rawSymbol = item.attributes?.symbol ?? ''
      const name      = item.attributes?.name ?? rawSymbol
      const decimals  = Number(item.attributes?.decimals ?? 18)
      const logoUrl   = item.attributes?.image_url ?? null
      const isStable  = STABLECOINS.has(addr) ? 1 : 0

      // Use ALWAYS_INCLUDE overrides if present
      const override = ALWAYS_INCLUDE[addr]
      const symbol        = (override?.[0] ?? rawSymbol.toLowerCase().replace(/\s+/g, '')) || addr.slice(2, 8)
      const displayName   = override?.[1] ?? name
      const canonicalSym  = override?.[2] ?? (isStable ? 'usd' : symbol)
      const stableFlag    = override?.[3] ?? isStable

      tokens.set(addr, { symbol, name: displayName, canonicalSymbol: canonicalSym, isStablecoin: stableFlag, decimals, logoUrl })
    }

    process.stdout.write(`  ${Math.min(i + CHUNK, addresses.length)}/${addresses.length} fetched\r`)
    if (i + CHUNK < addresses.length) await sleep(2200)
  }

  console.log(`\nGot details for ${tokens.size} tokens.`)
  return tokens
}

// ── Write ─────────────────────────────────────────────────────────────────────

async function writeTokens(tokens) {
  const now = Math.floor(Date.now() / 1000)
  let written = 0

  console.log(`\nWriting ${tokens.size} tokens to D1...`)

  for (const [address, t] of tokens) {
    // asset_metadata
    await d1Query(
      `INSERT OR REPLACE INTO asset_metadata
         (chain_id, token_address, symbol, name, decimals, canonical_symbol,
          price_symbol, is_stablecoin, is_spam, logo_url, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [CHAIN_ID, address, t.symbol, t.name, t.decimals,
       t.canonicalSymbol, t.symbol, t.isStablecoin, t.logoUrl, now],
    )

    // tokens (legacy registry used by priceUpdater symbol→address mapping)
    await d1Query(
      `INSERT OR REPLACE INTO tokens (symbol, name, canonical_symbol, source, source_ref, base_address)
       VALUES (?, ?, ?, 'geckoterminal', ?, ?)`,
      [t.symbol, t.name, t.canonicalSymbol, address, address],
    )

    written++
    process.stdout.write(`  ${written}/${tokens.size}\r`)
    await sleep(50) // avoid hammering D1 REST API
  }

  console.log(`\nDone — wrote ${written} tokens.`)
}

// ── Main ──────────────────────────────────────────────────────────────────────

const { addresses } = await discoverTokenAddresses()
console.log(`Total unique token addresses: ${addresses.length}`)

const tokens = await fetchAllTokenDetails(addresses)

await writeTokens(tokens)
console.log('\nToken seeding complete. Run backfill_prices.mjs next.')
