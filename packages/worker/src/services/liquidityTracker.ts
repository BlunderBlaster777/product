/**
 * LP PnL tracker — clean rebuild.
 *
 * Detection strategy:
 *  - CL (Aerodrome Slipstream, Uniswap V3): scan ERC-721 Transfer logs for
 *    known position-manager contracts → call positions(tokenId) on-chain.
 *  - V2 (Aerodrome V2): scan Mint/Burn logs on known factory-deployed pools
 *    where the wallet is the liquidity provider. (Not yet implemented —
 *    placeholder for when there is an actual V2 position to track.)
 *
 * PnL formulas:
 *  cost_basis          = SUM(deposit.value_usd)
 *  proceeds            = SUM(withdraw.value_usd) + SUM(collect.value_usd)
 *  realized_pnl        = proceeds − cost_basis                   (for closed / partial)
 *  unrealized_pnl      = current_value − remaining_cost_basis
 *  total_pnl           = realized_pnl + unrealized_pnl
 *  fee_pnl             = SUM(collect.value_usd) + unclaimed_fees_usd
 *  hodl_value          = benchmark_token0 * price0 + benchmark_token1 * price1
 *                        (benchmark fixed at deposit-time quantities, never adjusted)
 *  il                  = current_value − hodl_value
 *
 * D1 budget per sync (well within free tier):
 *  Reads:  ~5 per wallet (NFT transfers, existing positions, price series)
 *  Writes: ~4 per position (upsert position + events delete + event inserts + snapshot)
 */

import { getPublicClient } from '../lib/client'
import { fetchWalletNftTransfersForContracts } from '../fetchers/erc20logs'
import { CL_PROTOCOLS_BY_CHAIN, AERODROME_V2_FACTORY, type ClProtocolConfig } from '../lib/dexRegistry'
import { getAmountsForLiquidity, getSqrtRatioAtTick } from '../lib/uniswapV3Math'
import { CHAIN_CONFIGS } from '../lib/chains'
import type { Env } from '../types'

const DEFAULT_CHAIN_ID = 8453

// ── ABIs ─────────────────────────────────────────────────────────────────────

const NFPM_POSITIONS_ABI = [
  {
    type: 'function',
    stateMutability: 'view',
    name: 'positions',
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    outputs: [
      { name: 'nonce', type: 'uint96' },
      { name: 'operator', type: 'address' },
      { name: 'token0', type: 'address' },
      { name: 'token1', type: 'address' },
      { name: 'feeOrTickSpacing', type: 'int24' },
      { name: 'tickLower', type: 'int24' },
      { name: 'tickUpper', type: 'int24' },
      { name: 'liquidity', type: 'uint128' },
      { name: 'feeGrowthInside0LastX128', type: 'uint256' },
      { name: 'feeGrowthInside1LastX128', type: 'uint256' },
      { name: 'tokensOwed0', type: 'uint128' },
      { name: 'tokensOwed1', type: 'uint128' },
    ],
  },
] as const

const FACTORY_GET_POOL_FEE_ABI = [
  {
    type: 'function',
    stateMutability: 'view',
    name: 'getPool',
    inputs: [
      { name: 'tokenA', type: 'address' },
      { name: 'tokenB', type: 'address' },
      { name: 'fee', type: 'uint24' },
    ],
    outputs: [{ name: '', type: 'address' }],
  },
] as const

const FACTORY_GET_POOL_SPACING_ABI = [
  {
    type: 'function',
    stateMutability: 'view',
    name: 'getPool',
    inputs: [
      { name: 'tokenA', type: 'address' },
      { name: 'tokenB', type: 'address' },
      { name: 'tickSpacing', type: 'int24' },
    ],
    outputs: [{ name: '', type: 'address' }],
  },
] as const

const SLOT0_ABI = [
  {
    type: 'function',
    stateMutability: 'view',
    name: 'slot0',
    inputs: [],
    outputs: [
      { name: 'sqrtPriceX96', type: 'uint160' },
      { name: 'tick', type: 'int24' },
    ],
  },
] as const

// ── Types ─────────────────────────────────────────────────────────────────────

interface PriceSeries {
  dates: string[]
  prices: number[]
}

interface RawOnChainEvent {
  type: 'deposit' | 'withdraw' | 'collect'
  amount0: bigint
  amount1: bigint
  blockNumber: bigint
  txHash: string
  logIndex: number
}

interface PositionRow {
  id: string
  pool_address: string
  position_ref: string
  total_deposited_usd: number
  total_withdrawn_usd: number
  total_fees_collected_usd: number
}

interface EventRow {
  tx_hash: string
  log_index: number
  block_number: number
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function numeric(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

function priceAt(series: PriceSeries | undefined, date: string): number | null {
  if (!series || series.dates.length === 0) return null
  let lo = 0, hi = series.dates.length - 1, result = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (series.dates[mid] <= date) { result = mid; lo = mid + 1 }
    else hi = mid - 1
  }
  return result >= 0 ? series.prices[result] : null
}

function latestPrice(series: PriceSeries | undefined): number | null {
  if (!series || series.prices.length === 0) return null
  return series.prices[series.prices.length - 1]
}

function dateOf(unixSec: number): string {
  return new Date(unixSec * 1000).toISOString().slice(0, 10)
}

function sqrtPriceX96ToPoolPrice(sqrtPriceX96: bigint, dec0: number, dec1: number): number {
  const f = Number(sqrtPriceX96) / 2 ** 96
  return f * f * 10 ** (dec0 - dec1)
}

function tickToToken0UsdPrice(tick: number, dec0: number, dec1: number, price1Usd: number | null): number | null {
  if (price1Usd == null) return null
  try {
    const sqrtX96 = getSqrtRatioAtTick(tick)
    return sqrtPriceX96ToPoolPrice(sqrtX96, dec0, dec1) * price1Usd
  } catch { return null }
}

// ── Price series loading ──────────────────────────────────────────────────────

async function loadPriceSeries(env: Env, symbols: string[]): Promise<Map<string, PriceSeries>> {
  const unique = Array.from(new Set(symbols.filter(Boolean)))
  const map = new Map<string, PriceSeries>()
  if (unique.length === 0) return map

  const CHUNK = 50
  for (let i = 0; i < unique.length; i += CHUNK) {
    const slice = unique.slice(i, i + CHUNK)
    const ph = slice.map(() => '?').join(',')
    const { results } = await env.PRICE_DB.prepare(
      `SELECT token_symbol, price_date, price_usd FROM token_prices
       WHERE token_symbol IN (${ph}) ORDER BY token_symbol, price_date ASC`,
    ).bind(...slice).all<{ token_symbol: string; price_date: string; price_usd: number }>()

    for (const row of results) {
      let s = map.get(row.token_symbol)
      if (!s) { s = { dates: [], prices: [] }; map.set(row.token_symbol, s) }
      s.dates.push(row.price_date)
      s.prices.push(row.price_usd)
    }
  }
  return map
}

async function loadTokenSymbols(env: Env, addresses: string[], chainId: number): Promise<Map<string, { symbol: string; decimals: number }>> {
  const map = new Map<string, { symbol: string; decimals: number }>()
  if (addresses.length === 0) return map

  const unique = Array.from(new Set(addresses.map(a => a.toLowerCase())))
  const ph = unique.map(() => '?').join(',')
  const { results } = await env.PRICE_DB.prepare(
    `SELECT token_address, symbol, decimals FROM asset_metadata WHERE chain_id = ? AND token_address IN (${ph})`,
  ).bind(chainId, ...unique).all<{ token_address: string; symbol: string; decimals: number }>()

  for (const row of results) map.set(row.token_address.toLowerCase(), { symbol: row.symbol, decimals: row.decimals ?? 18 })
  return map
}

// ── Block timestamp resolution (with simple in-process cache) ─────────────────

const blockTsCache = new Map<string, number>() // key: `${chainId}:${blockNumber}`

async function getBlockTimestamp(env: Env, blockNumber: bigint, chainId: number): Promise<number | null> {
  const key = `${chainId}:${blockNumber}`
  if (blockTsCache.has(key)) return blockTsCache.get(key)!
  try {
    const client = getPublicClient(env, chainId)
    const block = await client.getBlock({ blockNumber, includeTransactions: false })
    const ts = Number(block.timestamp)
    blockTsCache.set(key, ts)
    return ts
  } catch { return null }
}

function getRpcUrl(env: Env, chainId: number): string | undefined {
  const cfg = CHAIN_CONFIGS[chainId]
  if (!cfg) return undefined
  const envRecord = env as unknown as Record<string, string | undefined>
  // Prefer Infura for eth_getLogs (wider block range on free tier)
  if (cfg.infuraEnvKey) {
    const u = envRecord[cfg.infuraEnvKey]
    if (u) return u
  }
  if (cfg.rpcEnvKey) {
    const u = envRecord[cfg.rpcEnvKey]
    if (u) return u
  }
  return cfg.publicRpcFallbacks[0]
}

// ── Event topic0 hashes — verified against live Base mainnet logs ─────────────
// IncreaseLiquidity(uint256,uint128,uint256,uint256)
const TOPIC_INCREASE = '0x3067048beee31b25b2f1681f88dac838c8bba36af25bfb2b7cf7473a5847e35f'
// DecreaseLiquidity(uint256,uint128,uint256,uint256)
const TOPIC_DECREASE = '0x26f6a048ee9138f2c0ce266f322cb99228e8d619ae2bff30c67f8dcf9d2377b4'
// Collect(uint256,address,uint128,uint128)
const TOPIC_COLLECT  = '0x40d0efd1a53d60ecbf40971b9daf7dc90178c3aadc7aab1765632738fa8b8f01'

// ── CL on-chain event fetcher (direct eth_getLogs — viem getContractEvents times out in Workers) ──

async function fetchClEvents(
  env: Env,
  positionManagerAddress: string,
  tokenId: bigint,
  chainId: number,
  mintBlock?: bigint,
): Promise<{ events: RawOnChainEvent[]; complete: boolean }> {
  const rpcUrl = getRpcUrl(env, chainId)
  if (!rpcUrl) {
    console.error('fetchClEvents: no RPC URL available')
    return { events: [], complete: false }
  }

  // tokenId as 32-byte hex topic (topic1, indexed)
  const tokenIdTopic = '0x' + tokenId.toString(16).padStart(64, '0')
  const fromBlock = mintBlock != null ? ('0x' + mintBlock.toString(16)) : '0x0'

  try {
    const res = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'eth_getLogs',
        params: [{
          address: positionManagerAddress,
          topics: [
            [TOPIC_INCREASE, TOPIC_DECREASE, TOPIC_COLLECT],
            tokenIdTopic,
          ],
          fromBlock,
          toBlock: 'latest',
        }],
      }),
    })

    if (!res.ok) {
      const errText = await res.text().catch(() => '(unreadable)')
      console.error(`fetchClEvents: HTTP ${res.status}: ${errText.slice(0, 200)}`)
      return { events: [], complete: false }
    }

    const json = await res.json() as { result?: EthLog[]; error?: { message: string } }
    if (json.error) {
      console.error(`fetchClEvents: RPC error: ${json.error.message}`)
      return { events: [], complete: false }
    }

    const logs = json.result ?? []
    const events: RawOnChainEvent[] = logs.map(log => {
      // topic0 tells us the event type
      const topic0 = log.topics[0]?.toLowerCase()
      const type: 'deposit' | 'withdraw' | 'collect' =
        topic0 === TOPIC_INCREASE ? 'deposit'
        : topic0 === TOPIC_DECREASE ? 'withdraw'
        : 'collect'

      // data layout differs by event:
      // IncreaseLiquidity: liquidity(uint128), amount0(uint256), amount1(uint256) → 3 words
      // DecreaseLiquidity: liquidity(uint128), amount0(uint256), amount1(uint256) → 3 words
      // Collect:           recipient(address in word), amount0(uint128), amount1(uint128) → 3 words
      // For all three: amount0 is word[1], amount1 is word[2]
      const data = log.data.slice(2) // strip 0x
      const amount0 = BigInt('0x' + (data.slice(64, 128) || '0'))
      const amount1 = BigInt('0x' + (data.slice(128, 192) || '0'))

      return {
        type,
        amount0,
        amount1,
        blockNumber: BigInt(log.blockNumber),
        txHash: log.transactionHash,
        logIndex: parseInt(log.logIndex, 16),
      } satisfies RawOnChainEvent
    }).sort((a, b) => a.blockNumber === b.blockNumber
      ? a.logIndex - b.logIndex
      : Number(a.blockNumber - b.blockNumber))

    return { events, complete: true }
  } catch (err) {
    console.error(`fetchClEvents failed for tokenId ${tokenId}:`, err)
    return { events: [], complete: false }
  }
}

interface EthLog {
  topics: string[]
  data: string
  blockNumber: string
  transactionHash: string
  logIndex: string
}

// ── Account ID resolver ───────────────────────────────────────────────────────

async function resolveAccountId(env: Env, wallet: string): Promise<string | null> {
  const { results } = await env.DB.prepare(
    `SELECT account_id FROM account_wallets WHERE lower(wallet_address) = ?
     UNION
     SELECT account_id FROM monitored_wallets WHERE lower(target_wallet) = ?
     LIMIT 1`,
  ).bind(wallet, wallet).all<{ account_id: string }>()
  return results[0]?.account_id ?? null
}

// ── CL position sync ──────────────────────────────────────────────────────────

async function syncClPosition(
  env: Env,
  wallet: string,
  accountId: string | null,
  config: ClProtocolConfig,
  tokenId: bigint,
  chainId: number,
  now: number,
  mintBlock?: bigint,
): Promise<void> {
  const client = getPublicClient(env, chainId)

  // Read current on-chain state
  let positionData: Awaited<ReturnType<typeof client.readContract>>
  try {
    positionData = await client.readContract({
      address: config.positionManagerAddress,
      abi: NFPM_POSITIONS_ABI,
      functionName: 'positions',
      args: [tokenId],
    })
  } catch (err) {
    console.error(`positions(${tokenId}) failed:`, err)
    return
  }

  const [, , token0Raw, token1Raw, feeOrSpacing, tickLower, tickUpper, liquidity, , , tokensOwed0Raw, tokensOwed1Raw] = positionData as [
    bigint, string, string, string, number, number, number, bigint, bigint, bigint, bigint, bigint
  ]

  // Skip if fully exited with no owed tokens
  if (liquidity === 0n && tokensOwed0Raw === 0n && tokensOwed1Raw === 0n) return

  const token0 = (token0Raw as string).toLowerCase()
  const token1 = (token1Raw as string).toLowerCase()

  // Resolve pool address
  let poolAddress: string
  try {
    const addr = config.poolDiscriminator === 'fee'
      ? await client.readContract({ address: config.factoryAddress, abi: FACTORY_GET_POOL_FEE_ABI, functionName: 'getPool', args: [token0Raw as `0x${string}`, token1Raw as `0x${string}`, feeOrSpacing as number] })
      : await client.readContract({ address: config.factoryAddress, abi: FACTORY_GET_POOL_SPACING_ABI, functionName: 'getPool', args: [token0Raw as `0x${string}`, token1Raw as `0x${string}`, feeOrSpacing as number] })
    if (!addr || addr === '0x0000000000000000000000000000000000000000') return
    poolAddress = (addr as string).toLowerCase()
  } catch (err) {
    console.error(`getPool failed for tokenId ${tokenId}:`, err)
    return
  }

  // Read pool slot0 (current price + tick)
  let sqrtPriceX96: bigint, currentTick: number
  try {
    const [sp, ct] = await client.readContract({ address: poolAddress as `0x${string}`, abi: SLOT0_ABI, functionName: 'slot0' }) as [bigint, number]
    sqrtPriceX96 = sp
    currentTick = Number(ct)
  } catch (err) {
    console.error(`slot0 failed for pool ${poolAddress}:`, err)
    return
  }

  // Token metadata + prices
  const tokenMeta = await loadTokenSymbols(env, [token0, token1], chainId)
  const meta0 = tokenMeta.get(token0)
  const meta1 = tokenMeta.get(token1)
  const dec0 = meta0?.decimals ?? 18
  const dec1 = meta1?.decimals ?? 18
  const sym0 = meta0?.symbol ?? null
  const sym1 = meta1?.symbol ?? null

  const priceSeriesMap = await loadPriceSeries(env, [sym0, sym1].filter(Boolean) as string[])
  const series0 = sym0 ? priceSeriesMap.get(sym0) : undefined
  const series1 = sym1 ? priceSeriesMap.get(sym1) : undefined
  const currentPrice0 = latestPrice(series0)
  const currentPrice1 = latestPrice(series1)

  // Current token amounts from liquidity
  const sqrtLower = getSqrtRatioAtTick(Number(tickLower))
  const sqrtUpper = getSqrtRatioAtTick(Number(tickUpper))
  const { amount0: rawAmt0, amount1: rawAmt1 } = getAmountsForLiquidity(sqrtPriceX96, sqrtLower, sqrtUpper, liquidity as bigint)
  const currentToken0 = Number(rawAmt0) / 10 ** dec0
  const currentToken1 = Number(rawAmt1) / 10 ** dec1
  const tokensOwed0 = Number(tokensOwed0Raw as bigint) / 10 ** dec0
  const tokensOwed1 = Number(tokensOwed1Raw as bigint) / 10 ** dec1

  const currentValueUsd =
    currentPrice0 != null && currentPrice1 != null
      ? currentToken0 * currentPrice0 + currentToken1 * currentPrice1
      : null
  const unclaimedFeesUsd =
    (currentPrice0 != null ? tokensOwed0 * currentPrice0 : 0) +
    (currentPrice1 != null ? tokensOwed1 * currentPrice1 : 0)

  // Range context
  const isInRange = currentTick >= Number(tickLower) && currentTick < Number(tickUpper)
  const poolPrice = sqrtPriceX96ToPoolPrice(sqrtPriceX96, dec0, dec1)
  const priceLowerUsd = tickToToken0UsdPrice(Number(tickLower), dec0, dec1, currentPrice1)
  const priceUpperUsd = tickToToken0UsdPrice(Number(tickUpper), dec0, dec1, currentPrice1)

  // Upsert position row — get or create ID
  const posRef = tokenId.toString()
  const { results: existingRows } = await env.DB.prepare(
    `SELECT id, total_deposited_usd, total_withdrawn_usd, total_fees_collected_usd
     FROM lp_positions
     WHERE wallet_address = ? AND chain_id = ? AND protocol = ? AND pool_address = ? AND position_ref = ?`,
  ).bind(wallet, chainId, config.protocol, poolAddress, posRef)
   .all<PositionRow>()

  const existing = existingRows[0]
  const positionId = existing?.id ?? crypto.randomUUID()

  // Fetch on-chain events to compute running totals
  const { events: onChainEvents, complete } = await fetchClEvents(env, config.positionManagerAddress, tokenId, chainId, mintBlock)

  // Load already-persisted events to skip re-computing block timestamps for existing events
  const { results: persistedEventRows } = await env.DB.prepare(
    `SELECT tx_hash, log_index, block_number FROM lp_events WHERE position_id = ?`,
  ).bind(positionId).all<EventRow>()
  const persistedKeys = new Set(persistedEventRows.map(r => `${r.tx_hash}:${r.log_index}`))

  // Process each on-chain event
  let totalDepositedUsd = 0
  let totalWithdrawnUsd = 0
  let totalFeesCollectedUsd = 0
  let benchmarkToken0 = 0
  let benchmarkToken1 = 0
  let openedAt: number | null = null
  let closedAt: number | null = null
  let lastEventAt: number | null = null

  const newEventStatements: D1PreparedStatement[] = []

  for (const ev of onChainEvents) {
    const key = `${ev.txHash}:${ev.logIndex}`
    const ts = (await getBlockTimestamp(env, ev.blockNumber, chainId)) ?? now
    const dateStr = dateOf(ts)
    const p0 = priceAt(series0, dateStr) ?? currentPrice0
    const p1 = priceAt(series1, dateStr) ?? currentPrice1
    const amt0 = Number(ev.amount0) / 10 ** dec0
    const amt1 = Number(ev.amount1) / 10 ** dec1
    const valueUsd = (p0 != null ? amt0 * p0 : 0) + (p1 != null ? amt1 * p1 : 0)

    if (ev.type === 'deposit') {
      totalDepositedUsd += valueUsd
      benchmarkToken0 += amt0
      benchmarkToken1 += amt1
      openedAt ??= ts
    } else if (ev.type === 'withdraw') {
      totalWithdrawnUsd += valueUsd
      // Reduce benchmark proportionally to amounts withdrawn
      benchmarkToken0 = Math.max(0, benchmarkToken0 - amt0)
      benchmarkToken1 = Math.max(0, benchmarkToken1 - amt1)
      closedAt = ts
    } else {
      // Collect events: if paired with a Decrease in the same tx, Collect.amount includes
      // both principal (== Decrease.amount) and accrued fees. Extract just the fee portion.
      const pairedWithdraw = onChainEvents.find(e => e.type === 'withdraw' && e.txHash === ev.txHash)
      if (pairedWithdraw) {
        const feeAmt0 = Math.max(0, amt0 - Number(pairedWithdraw.amount0) / 10 ** dec0)
        const feeAmt1 = Math.max(0, amt1 - Number(pairedWithdraw.amount1) / 10 ** dec1)
        const feeValueUsd = (p0 != null ? feeAmt0 * p0 : 0) + (p1 != null ? feeAmt1 * p1 : 0)
        totalFeesCollectedUsd += feeValueUsd
      } else {
        totalFeesCollectedUsd += valueUsd
      }
    }

    lastEventAt = Math.max(lastEventAt ?? ts, ts)

    if (!persistedKeys.has(key)) {
      newEventStatements.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO lp_events
             (id, position_id, wallet_address, chain_id, tx_hash, log_index, block_number,
              block_timestamp, event_type, token0_amount, token1_amount,
              token0_price_usd, token1_price_usd, value_usd)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          crypto.randomUUID(), positionId, wallet, chainId,
          ev.txHash, ev.logIndex, Number(ev.blockNumber), ts,
          ev.type === 'deposit' ? 'deposit' : ev.type === 'withdraw' ? 'withdraw' : 'collect',
          amt0, amt1, p0, p1, valueUsd,
        ),
      )
    }
  }

  // PnL calculations
  // total_pnl = what you have now + what you've taken out + fees - what you put in
  const totalPnl = complete && currentValueUsd != null
    ? currentValueUsd + totalWithdrawnUsd + totalFeesCollectedUsd - totalDepositedUsd
    : null
  // unrealized_pnl = current mark-to-market vs. remaining cost basis
  // remaining_cost_basis = original cost of still-in-pool portion (approximated as deposited - withdrawn)
  const remainingCostBasis = complete
    ? Math.max(0, totalDepositedUsd - totalWithdrawnUsd)
    : null
  const unrealizedPnl = complete && currentValueUsd != null && remainingCostBasis != null
    ? currentValueUsd - remainingCostBasis
    : null
  // realized_pnl = total - unrealized = gains already crystallized (withdrawals + fees vs. their cost)
  const realizedPnl = totalPnl != null && unrealizedPnl != null
    ? totalPnl - unrealizedPnl
    : null
  const feePnl = totalFeesCollectedUsd + unclaimedFeesUsd > 0
    ? totalFeesCollectedUsd + unclaimedFeesUsd
    : 0
  const hodlValueUsd = complete && currentPrice0 != null && currentPrice1 != null
    ? benchmarkToken0 * currentPrice0 + benchmarkToken1 * currentPrice1
    : null
  const ilUsd = currentValueUsd != null && hodlValueUsd != null
    ? currentValueUsd - hodlValueUsd
    : null
  const ilPct = ilUsd != null && hodlValueUsd != null && hodlValueUsd > 0
    ? ilUsd / hodlValueUsd
    : null

  const status: 'open' | 'closed' = liquidity as bigint > 0n ? 'open' : 'closed'

  // Upsert position
  const stmts: D1PreparedStatement[] = [
    env.DB.prepare(
      `INSERT INTO lp_positions
         (id, account_id, wallet_address, chain_id, protocol, pool_address, position_ref, position_type,
          token0_address, token1_address, token0_symbol, token1_symbol, token0_decimals, token1_decimals,
          tick_lower, tick_upper, fee_or_spacing, status, opened_at, closed_at, last_event_at,
          total_deposited_usd, total_withdrawn_usd, total_fees_collected_usd,
          current_liquidity, current_token0_amount, current_token1_amount,
          unclaimed_fees_token0, unclaimed_fees_token1, current_value_usd, unclaimed_fees_usd,
          realized_pnl_usd, unrealized_pnl_usd, total_pnl_usd, fee_pnl_usd,
          hodl_value_usd, il_usd, il_pct,
          is_in_range, price_lower_usd, price_upper_usd, pool_price_token0,
          last_synced_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT (wallet_address, chain_id, protocol, pool_address, position_ref) DO UPDATE SET
         account_id = excluded.account_id,
         status = excluded.status,
         opened_at = COALESCE(lp_positions.opened_at, excluded.opened_at),
         closed_at = excluded.closed_at,
         last_event_at = excluded.last_event_at,
         total_deposited_usd = excluded.total_deposited_usd,
         total_withdrawn_usd = excluded.total_withdrawn_usd,
         total_fees_collected_usd = excluded.total_fees_collected_usd,
         current_liquidity = excluded.current_liquidity,
         current_token0_amount = excluded.current_token0_amount,
         current_token1_amount = excluded.current_token1_amount,
         unclaimed_fees_token0 = excluded.unclaimed_fees_token0,
         unclaimed_fees_token1 = excluded.unclaimed_fees_token1,
         current_value_usd = excluded.current_value_usd,
         unclaimed_fees_usd = excluded.unclaimed_fees_usd,
         realized_pnl_usd = excluded.realized_pnl_usd,
         unrealized_pnl_usd = excluded.unrealized_pnl_usd,
         total_pnl_usd = excluded.total_pnl_usd,
         fee_pnl_usd = excluded.fee_pnl_usd,
         hodl_value_usd = excluded.hodl_value_usd,
         il_usd = excluded.il_usd,
         il_pct = excluded.il_pct,
         is_in_range = excluded.is_in_range,
         price_lower_usd = excluded.price_lower_usd,
         price_upper_usd = excluded.price_upper_usd,
         pool_price_token0 = excluded.pool_price_token0,
         last_synced_at = excluded.last_synced_at,
         updated_at = excluded.updated_at`,
    ).bind(
      positionId, accountId, wallet, chainId, config.protocol, poolAddress, posRef, 'cl',
      token0, token1, sym0, sym1, dec0, dec1,
      Number(tickLower), Number(tickUpper), feeOrSpacing as number,
      status, openedAt, status === 'closed' ? closedAt : null, lastEventAt,
      totalDepositedUsd, totalWithdrawnUsd, totalFeesCollectedUsd,
      (liquidity as bigint).toString(), currentToken0, currentToken1,
      tokensOwed0, tokensOwed1, currentValueUsd, unclaimedFeesUsd,
      realizedPnl, unrealizedPnl, totalPnl, feePnl,
      hodlValueUsd, ilUsd, ilPct,
      isInRange ? 1 : 0, priceLowerUsd, priceUpperUsd, poolPrice,
      now, now,
    ),
  ]

  // Daily snapshot (one per UTC day via ON CONFLICT)
  const today = new Date(now * 1000).toISOString().slice(0, 10)
  stmts.push(
    env.DB.prepare(
      `INSERT INTO lp_snapshots
         (id, position_id, wallet_address, chain_id, snapshot_date,
          current_value_usd, unclaimed_fees_usd, total_pnl_usd,
          hodl_value_usd, il_usd, token0_amount, token1_amount,
          pool_price_token0, is_in_range)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT (position_id, snapshot_date) DO UPDATE SET
         current_value_usd = excluded.current_value_usd,
         unclaimed_fees_usd = excluded.unclaimed_fees_usd,
         total_pnl_usd = excluded.total_pnl_usd,
         hodl_value_usd = excluded.hodl_value_usd,
         il_usd = excluded.il_usd,
         token0_amount = excluded.token0_amount,
         token1_amount = excluded.token1_amount,
         pool_price_token0 = excluded.pool_price_token0,
         is_in_range = excluded.is_in_range`,
    ).bind(
      crypto.randomUUID(), positionId, wallet, chainId, today,
      currentValueUsd, unclaimedFeesUsd, totalPnl,
      hodlValueUsd, ilUsd, currentToken0, currentToken1,
      poolPrice, isInRange ? 1 : 0,
    ),
  )

  // New events
  for (const s of newEventStatements) stmts.push(s)

  const CHUNK = 40
  for (let i = 0; i < stmts.length; i += CHUNK) await env.DB.batch(stmts.slice(i, i + CHUNK))

  console.log(`liquidityTracker: synced ${config.protocol} tokenId=${tokenId} pool=${poolAddress} chain=${chainId} status=${status}`)
}

// ── V2 ABIs ───────────────────────────────────────────────────────────────────

const V2_POOL_ABI = [
  {
    type: 'function', stateMutability: 'view', name: 'factory',
    inputs: [], outputs: [{ name: '', type: 'address' }],
  },
  {
    type: 'function', stateMutability: 'view', name: 'token0',
    inputs: [], outputs: [{ name: '', type: 'address' }],
  },
  {
    type: 'function', stateMutability: 'view', name: 'token1',
    inputs: [], outputs: [{ name: '', type: 'address' }],
  },
  {
    type: 'function', stateMutability: 'view', name: 'getReserves',
    inputs: [],
    outputs: [
      { name: 'reserve0', type: 'uint256' },
      { name: 'reserve1', type: 'uint256' },
      { name: 'blockTimestampLast', type: 'uint32' },
    ],
  },
  {
    type: 'function', stateMutability: 'view', name: 'totalSupply',
    inputs: [], outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function', stateMutability: 'view', name: 'balanceOf',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function', stateMutability: 'view', name: 'stable',
    inputs: [], outputs: [{ name: '', type: 'bool' }],
  },
] as const

// Mint(address indexed sender, uint amount0, uint amount1)
const V2_TOPIC_MINT = '0x4c209b5fc8ad50758f13e2e1088ba56a560dff690a1c6fef26394f4c03821c4f'
// Burn(address indexed sender, uint amount0, uint amount1, address indexed to)
const V2_TOPIC_BURN = '0xdccd412f0b1252819cb1fd330b93224ca42612892bb3f4f789976e6d81936496'

// ── V2 pool event fetcher ─────────────────────────────────────────────────────

async function fetchV2Events(
  env: Env,
  poolAddress: string,
  walletAddress: string,
  chainId: number,
): Promise<{ mints: { amount0: bigint; amount1: bigint; blockNumber: bigint; txHash: string; logIndex: number }[]; burns: { amount0: bigint; amount1: bigint; blockNumber: bigint; txHash: string; logIndex: number }[] }> {
  const rpcUrl = getRpcUrl(env, chainId)
  if (!rpcUrl) return { mints: [], burns: [] }

  const paddedWallet = '0x' + walletAddress.replace(/^0x/i, '').toLowerCase().padStart(64, '0')

  try {
    const res = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 1, method: 'eth_getLogs',
        params: [{
          address: poolAddress,
          topics: [[V2_TOPIC_MINT, V2_TOPIC_BURN], paddedWallet],
          fromBlock: '0x0',
          toBlock: 'latest',
        }],
      }),
    })
    if (!res.ok) return { mints: [], burns: [] }
    const json = await res.json() as { result?: EthLog[]; error?: { message: string } }
    if (json.error || !json.result) return { mints: [], burns: [] }

    const mints: { amount0: bigint; amount1: bigint; blockNumber: bigint; txHash: string; logIndex: number }[] = []
    const burns: { amount0: bigint; amount1: bigint; blockNumber: bigint; txHash: string; logIndex: number }[] = []

    for (const log of json.result) {
      const topic0 = log.topics[0]?.toLowerCase()
      const data = log.data.slice(2)
      // Mint/Burn data: amount0(uint256), amount1(uint256) = 2 words
      const amount0 = BigInt('0x' + (data.slice(0, 64) || '0'))
      const amount1 = BigInt('0x' + (data.slice(64, 128) || '0'))
      const entry = {
        amount0, amount1,
        blockNumber: BigInt(log.blockNumber),
        txHash: log.transactionHash,
        logIndex: parseInt(log.logIndex, 16),
      }
      if (topic0 === V2_TOPIC_MINT) mints.push(entry)
      else burns.push(entry)
    }

    return { mints, burns }
  } catch { return { mints: [], burns: [] } }
}

// ── V2 pool candidate discovery ───────────────────────────────────────────────

// Checks if a contract address is an Aerodrome V2 pool by calling factory().
// Results are cached in-process to avoid repeat RPC calls within one sync run.
const v2PoolCache = new Map<string, boolean>()

async function isAerodromeV2Pool(env: Env, address: string, chainId: number): Promise<boolean> {
  const cacheKey = `${chainId}:${address.toLowerCase()}`
  if (v2PoolCache.has(cacheKey)) return v2PoolCache.get(cacheKey)!
  try {
    const client = getPublicClient(env, chainId)
    const factory = await client.readContract({
      address: address.toLowerCase() as `0x${string}`,
      abi: V2_POOL_ABI,
      functionName: 'factory',
    })
    const result = (factory as string).toLowerCase() === AERODROME_V2_FACTORY.toLowerCase()
    v2PoolCache.set(cacheKey, result)
    return result
  } catch {
    v2PoolCache.set(cacheKey, false)
    return false
  }
}

// ── V2 position sync ──────────────────────────────────────────────────────────

async function syncV2Position(
  env: Env,
  wallet: string,
  accountId: string | null,
  poolAddress: string,
  chainId: number,
  now: number,
): Promise<void> {
  const client = getPublicClient(env, chainId)

  // Read pool state in parallel
  let token0Raw: string, token1Raw: string, reserves: readonly [bigint, bigint, number],
      totalSupply: bigint, balance: bigint, isStable: boolean

  try {
    ;[token0Raw, token1Raw, reserves, totalSupply, balance, isStable] = await Promise.all([
      client.readContract({ address: poolAddress as `0x${string}`, abi: V2_POOL_ABI, functionName: 'token0' }) as Promise<string>,
      client.readContract({ address: poolAddress as `0x${string}`, abi: V2_POOL_ABI, functionName: 'token1' }) as Promise<string>,
      client.readContract({ address: poolAddress as `0x${string}`, abi: V2_POOL_ABI, functionName: 'getReserves' }) as Promise<readonly [bigint, bigint, number]>,
      client.readContract({ address: poolAddress as `0x${string}`, abi: V2_POOL_ABI, functionName: 'totalSupply' }) as Promise<bigint>,
      client.readContract({ address: poolAddress as `0x${string}`, abi: V2_POOL_ABI, functionName: 'balanceOf', args: [wallet as `0x${string}`] }) as Promise<bigint>,
      client.readContract({ address: poolAddress as `0x${string}`, abi: V2_POOL_ABI, functionName: 'stable' }) as Promise<boolean>,
    ])
  } catch (err) {
    console.error(`v2: pool read failed for ${poolAddress}:`, err)
    return
  }

  // If wallet has zero balance and no existing position, nothing to do
  if (balance === 0n && totalSupply === 0n) return

  const token0 = (token0Raw as string).toLowerCase()
  const token1 = (token1Raw as string).toLowerCase()

  // Token metadata + prices
  const tokenMeta = await loadTokenSymbols(env, [token0, token1], chainId)
  const meta0 = tokenMeta.get(token0)
  const meta1 = tokenMeta.get(token1)
  const dec0 = meta0?.decimals ?? 18
  const dec1 = meta1?.decimals ?? 18
  const sym0 = meta0?.symbol ?? null
  const sym1 = meta1?.symbol ?? null

  const priceSeriesMap = await loadPriceSeries(env, [sym0, sym1].filter(Boolean) as string[])
  const series0 = sym0 ? priceSeriesMap.get(sym0) : undefined
  const series1 = sym1 ? priceSeriesMap.get(sym1) : undefined
  const currentPrice0 = latestPrice(series0)
  const currentPrice1 = latestPrice(series1)

  // Wallet's share of pool reserves
  const share = totalSupply > 0n ? Number(balance) / Number(totalSupply) : 0
  const walletToken0 = (Number(reserves[0]) / 10 ** dec0) * share
  const walletToken1 = (Number(reserves[1]) / 10 ** dec1) * share
  const currentValueUsd =
    currentPrice0 != null && currentPrice1 != null
      ? walletToken0 * currentPrice0 + walletToken1 * currentPrice1
      : null

  // Fetch on-chain Mint/Burn events for this wallet+pool
  const { mints, burns } = await fetchV2Events(env, poolAddress, wallet, chainId)

  // Upsert position row
  const posRef = poolAddress // V2 has one position per wallet per pool
  const { results: existingRows } = await env.DB.prepare(
    `SELECT id FROM lp_positions
     WHERE wallet_address = ? AND chain_id = ? AND protocol = 'aerodrome_v2' AND pool_address = ? AND position_ref = ?`,
  ).bind(wallet, chainId, poolAddress, posRef).all<{ id: string }>()

  const positionId = existingRows[0]?.id ?? crypto.randomUUID()

  // Process events to compute totals
  let totalDepositedUsd = 0
  let totalWithdrawnUsd = 0
  let benchmarkToken0 = 0
  let benchmarkToken1 = 0
  let openedAt: number | null = null
  let closedAt: number | null = null
  let lastEventAt: number | null = null

  const { results: persistedEventRows } = await env.DB.prepare(
    `SELECT tx_hash, log_index FROM lp_events WHERE position_id = ?`,
  ).bind(positionId).all<{ tx_hash: string; log_index: number }>()
  const persistedKeys = new Set(persistedEventRows.map(r => `${r.tx_hash}:${r.log_index}`))

  const newEventStatements: D1PreparedStatement[] = []

  const allEvents = [
    ...mints.map(e => ({ ...e, type: 'deposit' as const })),
    ...burns.map(e => ({ ...e, type: 'withdraw' as const })),
  ].sort((a, b) => a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : Number(a.blockNumber - b.blockNumber))

  for (const ev of allEvents) {
    const ts = (await getBlockTimestamp(env, ev.blockNumber, chainId)) ?? now
    const dateStr = dateOf(ts)
    const p0 = priceAt(series0, dateStr) ?? currentPrice0
    const p1 = priceAt(series1, dateStr) ?? currentPrice1
    const amt0 = Number(ev.amount0) / 10 ** dec0
    const amt1 = Number(ev.amount1) / 10 ** dec1
    const valueUsd = (p0 != null ? amt0 * p0 : 0) + (p1 != null ? amt1 * p1 : 0)

    if (ev.type === 'deposit') {
      totalDepositedUsd += valueUsd
      benchmarkToken0 += amt0
      benchmarkToken1 += amt1
      openedAt ??= ts
    } else {
      totalWithdrawnUsd += valueUsd
      benchmarkToken0 = Math.max(0, benchmarkToken0 - amt0)
      benchmarkToken1 = Math.max(0, benchmarkToken1 - amt1)
      closedAt = ts
    }
    lastEventAt = Math.max(lastEventAt ?? ts, ts)

    const key = `${ev.txHash}:${ev.logIndex}`
    if (!persistedKeys.has(key)) {
      newEventStatements.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO lp_events
             (id, position_id, wallet_address, chain_id, tx_hash, log_index, block_number,
              block_timestamp, event_type, token0_amount, token1_amount,
              token0_price_usd, token1_price_usd, value_usd)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          crypto.randomUUID(), positionId, wallet, chainId,
          ev.txHash, ev.logIndex, Number(ev.blockNumber), ts,
          ev.type === 'deposit' ? 'deposit' : 'withdraw',
          amt0, amt1, p0, p1, valueUsd,
        ),
      )
    }
  }

  const status: 'open' | 'closed' = balance > 0n ? 'open' : 'closed'
  const remainingCostBasis = Math.max(0, totalDepositedUsd - totalWithdrawnUsd)
  const unrealizedPnl = currentValueUsd != null ? currentValueUsd - remainingCostBasis : null
  const totalPnl = currentValueUsd != null ? currentValueUsd + totalWithdrawnUsd - totalDepositedUsd : null
  const realizedPnl = totalPnl != null && unrealizedPnl != null ? totalPnl - unrealizedPnl : null
  const hodlValueUsd = currentPrice0 != null && currentPrice1 != null
    ? benchmarkToken0 * currentPrice0 + benchmarkToken1 * currentPrice1
    : null
  const ilUsd = currentValueUsd != null && hodlValueUsd != null ? currentValueUsd - hodlValueUsd : null
  const ilPct = ilUsd != null && hodlValueUsd != null && hodlValueUsd > 0 ? ilUsd / hodlValueUsd : null
  const protocol = isStable ? 'aerodrome_v2_stable' : 'aerodrome_v2'
  const today = new Date(now * 1000).toISOString().slice(0, 10)

  const stmts: D1PreparedStatement[] = [
    env.DB.prepare(
      `INSERT INTO lp_positions
         (id, account_id, wallet_address, chain_id, protocol, pool_address, position_ref, position_type,
          token0_address, token1_address, token0_symbol, token1_symbol, token0_decimals, token1_decimals,
          tick_lower, tick_upper, fee_or_spacing, status, opened_at, closed_at, last_event_at,
          total_deposited_usd, total_withdrawn_usd, total_fees_collected_usd,
          current_liquidity, current_token0_amount, current_token1_amount,
          unclaimed_fees_token0, unclaimed_fees_token1, current_value_usd, unclaimed_fees_usd,
          realized_pnl_usd, unrealized_pnl_usd, total_pnl_usd, fee_pnl_usd,
          hodl_value_usd, il_usd, il_pct,
          is_in_range, price_lower_usd, price_upper_usd, pool_price_token0,
          last_synced_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT (wallet_address, chain_id, protocol, pool_address, position_ref) DO UPDATE SET
         account_id = excluded.account_id,
         status = excluded.status,
         opened_at = COALESCE(lp_positions.opened_at, excluded.opened_at),
         closed_at = excluded.closed_at,
         last_event_at = excluded.last_event_at,
         total_deposited_usd = excluded.total_deposited_usd,
         total_withdrawn_usd = excluded.total_withdrawn_usd,
         current_liquidity = excluded.current_liquidity,
         current_token0_amount = excluded.current_token0_amount,
         current_token1_amount = excluded.current_token1_amount,
         current_value_usd = excluded.current_value_usd,
         realized_pnl_usd = excluded.realized_pnl_usd,
         unrealized_pnl_usd = excluded.unrealized_pnl_usd,
         total_pnl_usd = excluded.total_pnl_usd,
         hodl_value_usd = excluded.hodl_value_usd,
         il_usd = excluded.il_usd,
         il_pct = excluded.il_pct,
         last_synced_at = excluded.last_synced_at,
         updated_at = excluded.updated_at`,
    ).bind(
      positionId, accountId, wallet, chainId, protocol, poolAddress, posRef, 'v2',
      token0, token1, sym0, sym1, dec0, dec1,
      null, null, null,
      status, openedAt, status === 'closed' ? closedAt : null, lastEventAt,
      totalDepositedUsd, totalWithdrawnUsd, 0,
      balance.toString(), walletToken0, walletToken1,
      0, 0, currentValueUsd, 0,
      realizedPnl, unrealizedPnl, totalPnl, 0,
      hodlValueUsd, ilUsd, ilPct,
      1, null, null, null,
      now, now,
    ),
    env.DB.prepare(
      `INSERT INTO lp_snapshots
         (id, position_id, wallet_address, chain_id, snapshot_date,
          current_value_usd, unclaimed_fees_usd, total_pnl_usd,
          hodl_value_usd, il_usd, token0_amount, token1_amount,
          pool_price_token0, is_in_range)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT (position_id, snapshot_date) DO UPDATE SET
         current_value_usd = excluded.current_value_usd,
         total_pnl_usd = excluded.total_pnl_usd,
         hodl_value_usd = excluded.hodl_value_usd,
         il_usd = excluded.il_usd,
         token0_amount = excluded.token0_amount,
         token1_amount = excluded.token1_amount`,
    ).bind(
      crypto.randomUUID(), positionId, wallet, chainId, today,
      currentValueUsd, 0, totalPnl, hodlValueUsd, ilUsd,
      walletToken0, walletToken1, null, 1,
    ),
    ...newEventStatements,
  ]

  const CHUNK = 40
  for (let i = 0; i < stmts.length; i += CHUNK) await env.DB.batch(stmts.slice(i, i + CHUNK))

  console.log(`liquidityTracker: synced aerodrome_v2 pool=${poolAddress} wallet=${wallet} status=${status}`)
}

// ── Public entry points ───────────────────────────────────────────────────────

export async function syncWalletLiquidityPositions(
  env: Env,
  walletAddress: string,
  chainId: number = DEFAULT_CHAIN_ID,
): Promise<void> {
  const wallet = walletAddress.toLowerCase()
  const now = Math.floor(Date.now() / 1000)
  const accountId = await resolveAccountId(env, wallet)

  // Clear block timestamp cache between wallet syncs to avoid unbounded growth
  blockTsCache.clear()

  const clProtocols = CL_PROTOCOLS_BY_CHAIN[chainId] ?? {}

  // Aerodrome V2 — Base-only protocol; skip on other chains
  if (chainId === 8453) {
    const { results: transfers } = await env.DB.prepare(
      `SELECT DISTINCT contract_address FROM wallet_token_transfers
       WHERE wallet_address = ? AND chain_id = ?`,
    ).bind(wallet, chainId).all<{ contract_address: string }>()

    const known = await loadTokenSymbols(env, transfers.map(r => r.contract_address), chainId)
    const unknownAddresses = transfers
      .map(r => r.contract_address.toLowerCase())
      .filter(addr => !known.has(addr))

    const v2Pools: string[] = []
    for (const addr of unknownAddresses) {
      if (await isAerodromeV2Pool(env, addr, chainId)) v2Pools.push(addr)
    }

    for (const poolAddress of v2Pools) {
      await syncV2Position(env, wallet, accountId, poolAddress, chainId, now)
    }
  }

  // CL protocols — chain-specific registry
  for (const config of Object.values(clProtocols)) {
    const transfers = await fetchWalletNftTransfersForContracts(env, wallet, [config.positionManagerAddress], '0x0', chainId)

    // Determine which tokenIds the wallet currently holds or has ever held.
    // Also capture mint block (first Transfer from 0x0) to narrow the event scan range.
    const lastTransferByTokenId = new Map<string, string>() // tokenId → last 'to' address
    const mintBlockByTokenId = new Map<string, bigint>()    // tokenId → block of first mint
    for (const t of transfers) {
      if (!t.erc721TokenId) continue
      lastTransferByTokenId.set(t.erc721TokenId, t.to.toLowerCase())
      if (t.from.toLowerCase() === '0x0000000000000000000000000000000000000000' && !mintBlockByTokenId.has(t.erc721TokenId)) {
        mintBlockByTokenId.set(t.erc721TokenId, BigInt(t.blockNum))
      }
    }

    for (const [tokenIdHex, lastTo] of lastTransferByTokenId) {
      const tokenId = BigInt(tokenIdHex)
      if (lastTo !== wallet) {
        // Position was transferred out — mark closed if we have it
        await env.DB.prepare(
          `UPDATE lp_positions SET status = 'closed', updated_at = ?
           WHERE wallet_address = ? AND chain_id = ? AND protocol = ? AND position_ref = ?`,
        ).bind(now, wallet, chainId, config.protocol, tokenId.toString()).run()
        continue
      }
      const mintBlock = mintBlockByTokenId.get(tokenIdHex)
      await syncClPosition(env, wallet, accountId, config, tokenId, chainId, now, mintBlock)
    }
  }
}

export async function refreshAllLiquidityPositions(env: Env): Promise<void> {
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT wallet_address, chain_id FROM lp_positions`,
  ).all<{ wallet_address: string; chain_id: number }>()

  for (const { wallet_address, chain_id } of results) {
    try {
      await syncWalletLiquidityPositions(env, wallet_address, chain_id)
    } catch (err) {
      console.error(`liquidityTracker: refresh failed for ${wallet_address} on chain ${chain_id}:`, err)
    }
  }
}
