import { fetchWalletErc20Transfers, type RawAssetTransfer } from '../fetchers/erc20logs'
import { syncWalletLiquidityPositions } from './liquidityTracker'
import { getChainConfig } from '../lib/chains'
import type { Env } from '../types'

// Default chain ID used for monitored wallets and legacy API callers.
// syncWalletTransactions now accepts chainId as a parameter; this constant
// is kept only as the default value so callers that don't pass one
// (registration flow, manual sync trigger) still work on Base.
const CHAIN_ID = 8453

interface TokenLookup {
  symbol: string
  canonical_symbol: string
  decimals: number
}

interface LotState {
  id: string
  acquired_at: number
  amount_remaining: number
  cost_basis_per_unit_usd: number
  source: 'trade' | 'unknown'
  isNew: boolean
}

interface PriceSeries {
  dates: string[] // ascending
  prices: number[]
}

const SQL_CHUNK_SIZE = 300

/**
 * The free Workers plan caps subrequests (including D1 calls) at 50 per
 * invocation. A naive "one DB call per transfer" design blows through that
 * for any wallet with more than a handful of transfers in a tracked token.
 * Everything below is built to do its reads up-front in a few queries,
 * simulate the FIFO ledger entirely in memory, and write everything back in
 * one batched D1 call — so the DB cost is ~constant regardless of how many
 * transfers a wallet has.
 */

async function loadTokenLookup(env: Env, chainId: number): Promise<Map<string, TokenLookup>> {
  const { results } = await env.PRICE_DB.prepare(
    `SELECT t.symbol, t.canonical_symbol, t.base_address, COALESCE(m.decimals, 18) AS decimals
     FROM tokens t
     LEFT JOIN asset_metadata m ON m.token_address = t.base_address AND m.chain_id = ?
     WHERE t.base_address IS NOT NULL AND t.chain_id = ?`,
  ).bind(chainId, chainId).all<{ symbol: string; canonical_symbol: string; base_address: string; decimals: number }>()

  const map = new Map<string, TokenLookup>()
  for (const row of results) {
    map.set(row.base_address.toLowerCase(), { symbol: row.symbol, canonical_symbol: row.canonical_symbol, decimals: row.decimals ?? 18 })
  }
  return map
}

async function loadPriceSeries(env: Env, symbols: string[]): Promise<Map<string, PriceSeries>> {
  const map = new Map<string, PriceSeries>()
  if (symbols.length === 0) return map

  for (let index = 0; index < symbols.length; index += SQL_CHUNK_SIZE) {
    const chunk = symbols.slice(index, index + SQL_CHUNK_SIZE)
    const placeholders = chunk.map(() => '?').join(',')
    const { results } = await env.PRICE_DB.prepare(
      `SELECT token_symbol, price_date, price_usd FROM token_prices
       WHERE token_symbol IN (${placeholders}) ORDER BY token_symbol, price_date ASC`,
    )
      .bind(...chunk)
      .all<{ token_symbol: string; price_date: string; price_usd: number }>()

    for (const row of results) {
      let series = map.get(row.token_symbol)
      if (!series) {
        series = { dates: [], prices: [] }
        map.set(row.token_symbol, series)
      }
      series.dates.push(row.price_date)
      series.prices.push(row.price_usd)
    }
  }

  return map
}

/** Latest price at or before `dateStr` via binary search; null if none exists yet. */
function priceAt(series: PriceSeries | undefined, dateStr: string): number | null {
  if (!series || series.dates.length === 0) return null
  let lo = 0
  let hi = series.dates.length - 1
  let result = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (series.dates[mid] <= dateStr) {
      result = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return result >= 0 ? series.prices[result] : null
}

function latestPrice(series: PriceSeries | undefined): number | null {
  if (!series || series.prices.length === 0) return null
  return series.prices[series.prices.length - 1]
}

async function loadOpenLots(
  env: Env,
  wallet: string,
  tokenAddresses: string[],
  chainId: number,
): Promise<{ lotsByToken: Map<string, LotState[]>; existingLotKeys: Set<string> }> {
  const lotsByToken = new Map<string, LotState[]>()
  const existingLotKeys = new Set<string>()
  if (tokenAddresses.length === 0) return { lotsByToken, existingLotKeys }

  for (let index = 0; index < tokenAddresses.length; index += SQL_CHUNK_SIZE) {
    const chunk = tokenAddresses.slice(index, index + SQL_CHUNK_SIZE)
    const placeholders = chunk.map(() => '?').join(',')
    const { results } = await env.DB.prepare(
      `SELECT id, token_address, acquired_at, amount_remaining, cost_basis_per_unit_usd,
              acquisition_tx_hash, acquisition_log_index, source_transfer_type
       FROM wallet_token_lots
       WHERE wallet_address = ? AND chain_id = ? AND token_address IN (${placeholders})
       ORDER BY token_address, acquired_at ASC`,
    )
      .bind(wallet, chainId, ...chunk)
      .all<{
        id: string
        token_address: string
        acquired_at: number
        amount_remaining: number
        cost_basis_per_unit_usd: number
        acquisition_tx_hash: string
        acquisition_log_index: number
        source_transfer_type: string
      }>()

    for (const row of results) {
      existingLotKeys.add(`${row.acquisition_tx_hash}:${row.acquisition_log_index}`)
      if (row.amount_remaining <= 0) continue
      const list = lotsByToken.get(row.token_address) ?? []
      list.push({
        id: row.id,
        acquired_at: row.acquired_at,
        amount_remaining: row.amount_remaining,
        cost_basis_per_unit_usd: row.cost_basis_per_unit_usd,
        source: row.source_transfer_type === 'unknown' ? 'unknown' : 'trade',
        isNew: false,
      })
      lotsByToken.set(row.token_address, list)
    }
  }

  return { lotsByToken, existingLotKeys }
}

function decimalAmount(transfer: RawAssetTransfer, knownDecimals?: number): number {
  if (transfer.value != null) return transfer.value
  const decimals = transfer.rawContract.decimal
    ? parseInt(transfer.rawContract.decimal, 16)
    : (knownDecimals ?? 18)
  const raw = transfer.rawContract.value ? BigInt(transfer.rawContract.value) : 0n
  return Number(raw) / 10 ** decimals
}

/**
 * Syncs one wallet's ERC-20 transfer history on the given chain since its
 * last synced block, simulates FIFO cost-basis accounting in memory for
 * tokens we have price data for, and writes everything back in a single
 * batched D1 call. Tokens outside our price-tracked registry are still
 * recorded in wallet_token_transfers (for audit) but skipped for lot/PnL
 * accounting.
 *
 * @param chainId  EVM chain ID (default: 8453 — Base).
 */
export async function syncWalletTransactions(
  env: Env,
  walletAddress: string,
  chainId: number = CHAIN_ID,
): Promise<void> {
  const wallet = walletAddress.toLowerCase()
  const now = Math.floor(Date.now() / 1000)
  const chainCfg = getChainConfig(chainId)
  const tokenLookup = await loadTokenLookup(env, chainId)

  await env.DB.prepare(
    `INSERT INTO wallet_sync_state (wallet_address, chain_id, sync_source, sync_status, last_error, updated_at)
     VALUES (?, ?, 'infura', 'running', NULL, ?)
     ON CONFLICT (wallet_address, chain_id) DO UPDATE SET
       sync_status = 'running',
       last_error = NULL,
       updated_at = excluded.updated_at`,
  )
    .bind(wallet, chainId, now)
    .run()

  const { results: syncRows } = await env.DB.prepare(
    'SELECT last_synced_block FROM wallet_sync_state WHERE wallet_address = ? AND chain_id = ?',
  )
    .bind(wallet, chainId)
    .all<{ last_synced_block: number | null }>()

  const lastSyncedBlock = syncRows[0]?.last_synced_block ?? null

  let startBlock = chainCfg.initialSyncBlock
  if (lastSyncedBlock === null) {
    // First sync: start from the block corresponding to the earliest price date
    // we have in PRICE_DB, so cost basis can be recorded for any buy from day one.
    // Use chain-specific genesis time and block rate for the estimation.
    const chainGenesisUnix: Record<number, number> = {
      8453:  1691539200, // Base:     2023-08-09 UTC
      1:     1438269988, // Ethereum: 2015-07-30 UTC
      42161: 1622243954, // Arbitrum: 2021-05-28 UTC
      10:    1636665360, // Optimism: 2021-11-11 UTC
      137:   1590824836, // Polygon:  2020-05-30 UTC
    }
    const chainBlocksPerSec: Record<number, number> = {
      8453:  0.5,   // ~2s per block
      1:     0.083, // ~12s per block
      42161: 3.7,   // ~0.27s per block
      10:    0.5,   // ~2s per block
      137:   2.0,   // ~0.5s per block
    }
    const genesisUnix = chainGenesisUnix[chainId] ?? 1691539200
    const blocksPerSec = chainBlocksPerSec[chainId] ?? 0.5
    const priceFloorDate = chainId === 8453 ? '2023-08-09' : '2020-01-01'
    try {
      const { results: priceFloor } = await env.PRICE_DB.prepare(
        `SELECT MIN(price_date) AS earliest FROM token_prices WHERE price_date >= ?`,
      ).bind(priceFloorDate).all<{ earliest: string | null }>()
      const earliest = priceFloor[0]?.earliest
      if (earliest) {
        const ts = Math.floor(new Date(earliest + 'T00:00:00Z').getTime() / 1000)
        const block = Math.max(1, Math.floor((ts - genesisUnix) * blocksPerSec))
        startBlock = block
      }
    } catch {
      // fall back to hardcoded constant from chain config
    }
  }

  const fromBlockHex = lastSyncedBlock != null
    ? `0x${(lastSyncedBlock + 1).toString(16)}`
    : `0x${startBlock.toString(16)}`

  try {
    const { transfers, syncedUpToBlock } = await fetchWalletErc20Transfers(env, wallet, fromBlockHex, chainId)

    // Figure out which transfers touch a recognized (priced) token before
    // doing any further reads, so we only load price/lot data we'll need.
    const touchedTokenAddresses = new Set<string>()
    for (const t of transfers) {
      const addr = (t.rawContract.address ?? '').toLowerCase()
      if (tokenLookup.has(addr)) touchedTokenAddresses.add(addr)
    }
    const touchedSymbols = Array.from(
      new Set(Array.from(touchedTokenAddresses).map((addr) => tokenLookup.get(addr)!.symbol)),
    )

    const [priceSeriesBySymbol, { lotsByToken, existingLotKeys }] = await Promise.all([
      loadPriceSeries(env, touchedSymbols),
      loadOpenLots(env, wallet, Array.from(touchedTokenAddresses), chainId),
    ])

    const statements: D1PreparedStatement[] = []
    let maxBlock = syncedUpToBlock  // always advance to end of scanned range even if no transfers
    let lastTxHash: string | null = null

    for (const t of transfers) {
      const from = t.from?.toLowerCase()
      const to = t.to?.toLowerCase()
      if (from === to) continue // self-transfer, net zero

      const blockNum = parseInt(t.blockNum, 16)
      const blockTimestamp = t.metadata?.blockTimestamp
        ? Math.floor(new Date(t.metadata.blockTimestamp).getTime() / 1000)
        : now
      const dateStr = new Date(blockTimestamp * 1000).toISOString().slice(0, 10)
      const tokenAddress = (t.rawContract.address ?? '').toLowerCase()
      const lookup = tokenLookup.get(tokenAddress)
      const direction: 'in' | 'out' = to === wallet ? 'in' : 'out'
      const amount = decimalAmount(t, lookup?.decimals)
      const logIndex = parseInt(t.uniqueId.match(/:log:(\d+)$/)?.[1] ?? '0', 10)
      const series = lookup ? priceSeriesBySymbol.get(lookup.symbol) : undefined
      const priceAtTime = lookup ? priceAt(series, dateStr) : null

      statements.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO wallet_token_transfers
             (wallet_address, chain_id, tx_hash, log_index, block_number, block_timestamp,
              token_address, token_symbol, counterparty_address, direction, transfer_type,
              amount_raw, amount_decimal, price_symbol, price_usd_at_time, value_usd_at_time)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'trade', ?, ?, ?, ?, ?)`,
        ).bind(
          wallet,
          chainId,
          t.hash,
          logIndex,
          blockNum,
          blockTimestamp,
          tokenAddress,
          lookup?.symbol ?? t.asset ?? null,
          direction === 'in' ? from : to,
          direction,
          String(amount),
          amount,
          lookup?.symbol ?? null,
          priceAtTime,
          priceAtTime != null ? amount * priceAtTime : null,
        ),
      )

      if (lookup) {
        const lots = lotsByToken.get(tokenAddress) ?? []
        lotsByToken.set(tokenAddress, lots)

        if (direction === 'in') {
          const lotKey = `${t.hash}:${logIndex}`
          const lotId = crypto.randomUUID()
          const costPerUnit = priceAtTime ?? 0
          if (!existingLotKeys.has(lotKey)) {
            lots.push({
              id: lotId,
              acquired_at: blockTimestamp,
              amount_remaining: amount,
              cost_basis_per_unit_usd: costPerUnit,
              source: 'trade',
              isNew: true,
            })
          }
          statements.push(
            env.DB.prepare(
              `INSERT OR IGNORE INTO wallet_token_lots
                 (id, wallet_address, chain_id, token_address, token_symbol, acquisition_tx_hash,
                  acquisition_log_index, acquired_at, amount_acquired, amount_remaining,
                  cost_basis_total_usd, cost_basis_per_unit_usd, source_transfer_type)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'trade')`,
            ).bind(
              lotId,
              wallet,
              chainId,
              tokenAddress,
              lookup.symbol,
              t.hash,
              logIndex,
              blockTimestamp,
              amount,
              amount,
              amount * costPerUnit,
              costPerUnit,
            ),
          )
        } else if (direction === 'out') {
          let remaining = amount
          for (const lot of lots) {
            if (remaining <= 0) break
            if (lot.amount_remaining <= 0) continue
            const portion = Math.min(lot.amount_remaining, remaining)
            const proceeds = priceAtTime != null ? portion * priceAtTime : portion * lot.cost_basis_per_unit_usd
            // Unknown-origin lots have no reliable cost basis — force break-even to avoid phantom gains.
            const costBasis = lot.source === 'unknown' ? proceeds : portion * lot.cost_basis_per_unit_usd

            statements.push(
              env.DB.prepare(
                `INSERT INTO wallet_token_realized_pnl
                   (wallet_address, chain_id, token_address, token_symbol, disposal_tx_hash,
                    disposal_log_index, lot_id, disposed_at, amount_disposed, proceeds_usd,
                    cost_basis_usd, realized_pnl_usd, holding_period_seconds)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              ).bind(
                wallet,
                chainId,
                tokenAddress,
                lookup.symbol,
                t.hash,
                logIndex,
                lot.id,
                blockTimestamp,
                portion,
                proceeds,
                costBasis,
                proceeds - costBasis,
                blockTimestamp - lot.acquired_at,
              ),
            )

            lot.amount_remaining -= portion
            statements.push(
              env.DB.prepare('UPDATE wallet_token_lots SET amount_remaining = ? WHERE id = ?').bind(
                lot.amount_remaining,
                lot.id,
              ),
            )
            remaining -= portion
          }

          if (remaining > 0.0000001) {
            // No lot found — token arrived via an uncaptured path (LP withdrawal, DEX output, etc.).
            // Synthetic lot marked 'unknown'; disposal above forces break-even for unknown lots.
            const lotId = crypto.randomUUID()
            const proceeds = priceAtTime != null ? remaining * priceAtTime : 0
            statements.push(
              env.DB.prepare(
                `INSERT INTO wallet_token_lots
                   (id, wallet_address, chain_id, token_address, token_symbol, acquisition_tx_hash,
                    acquisition_log_index, acquired_at, amount_acquired, amount_remaining,
                    cost_basis_total_usd, cost_basis_per_unit_usd, source_transfer_type)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 'unknown')`,
              ).bind(lotId, wallet, chainId, tokenAddress, lookup.symbol, t.hash, logIndex, blockTimestamp, remaining),
            )
            statements.push(
              env.DB.prepare(
                `INSERT INTO wallet_token_realized_pnl
                   (wallet_address, chain_id, token_address, token_symbol, disposal_tx_hash,
                    disposal_log_index, lot_id, disposed_at, amount_disposed, proceeds_usd,
                    cost_basis_usd, realized_pnl_usd, holding_period_seconds)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
              ).bind(wallet, chainId, tokenAddress, lookup.symbol, t.hash, logIndex, lotId, blockTimestamp, remaining, proceeds, proceeds),
            )
          }
        }
      }

      if (blockNum > maxBlock) maxBlock = blockNum
      lastTxHash = t.hash
    }

    // Recompute each touched token's position entirely from the in-memory
    // lot state — no extra reads needed.
    for (const [tokenAddress, lots] of lotsByToken.entries()) {
      if (!touchedTokenAddresses.has(tokenAddress)) continue
      const lookup = tokenLookup.get(tokenAddress)
      if (!lookup) continue

      const quantity = lots.reduce((sum, l) => sum + l.amount_remaining, 0)
      const costBasisTotal = lots.reduce((sum, l) => sum + l.amount_remaining * l.cost_basis_per_unit_usd, 0)
      const lastPriceVal = latestPrice(priceSeriesBySymbol.get(lookup.symbol))
      const avgCostBasis = quantity > 0 ? costBasisTotal / quantity : null
      const unrealizedPnl = lastPriceVal != null ? quantity * lastPriceVal - costBasisTotal : null

      statements.push(
        env.DB.prepare(
          `INSERT INTO wallet_token_positions
             (wallet_address, chain_id, token_address, token_symbol, canonical_symbol, price_symbol,
              quantity, average_cost_basis_usd, cost_basis_total_usd, realized_pnl_usd,
              unrealized_pnl_usd, last_price_usd, last_priced_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, (
             SELECT COALESCE(SUM(realized_pnl_usd), 0) FROM wallet_token_realized_pnl
             WHERE wallet_address = ? AND chain_id = ? AND token_address = ?
           ), ?, ?, ?, ?)
           ON CONFLICT (wallet_address, chain_id, token_address) DO UPDATE SET
             quantity = excluded.quantity,
             average_cost_basis_usd = excluded.average_cost_basis_usd,
             cost_basis_total_usd = excluded.cost_basis_total_usd,
             realized_pnl_usd = excluded.realized_pnl_usd,
             unrealized_pnl_usd = excluded.unrealized_pnl_usd,
             last_price_usd = excluded.last_price_usd,
             last_priced_at = excluded.last_priced_at,
             updated_at = excluded.updated_at`,
        ).bind(
          wallet,
          chainId,
          tokenAddress,
          lookup.symbol,
          lookup.canonical_symbol,
          lookup.symbol,
          quantity,
          avgCostBasis,
          costBasisTotal,
          wallet,
          chainId,
          tokenAddress,
          unrealizedPnl,
          lastPriceVal,
          lastPriceVal != null ? now : null,
          now,
        ),
      )
    }

    statements.push(
      env.DB.prepare(
        `INSERT INTO wallet_sync_state (wallet_address, chain_id, sync_source, last_synced_block, last_synced_at, last_tx_hash, sync_status, last_error, updated_at)
         VALUES (?, ?, 'infura', ?, ?, ?, 'idle', NULL, ?)
         ON CONFLICT (wallet_address, chain_id) DO UPDATE SET
           last_synced_block = excluded.last_synced_block,
           last_synced_at = excluded.last_synced_at,
           last_tx_hash = COALESCE(excluded.last_tx_hash, wallet_sync_state.last_tx_hash),
           sync_status = 'idle',
           last_error = NULL,
           updated_at = excluded.updated_at`,
      ).bind(wallet, chainId, maxBlock > 0 ? maxBlock : null, now, lastTxHash, now),
    )

    // D1 batches are sent as a single network round-trip regardless of
    // statement count — this is what keeps subrequest usage flat no matter
    // how many transfers a wallet has. Chunk defensively in case a wallet
    // has an unusually large statement count for one batch call.
    const BATCH_CHUNK = 40
    for (let i = 0; i < statements.length; i += BATCH_CHUNK) {
      await env.DB.batch(statements.slice(i, i + BATCH_CHUNK))
    }

    await syncWalletLiquidityPositions(env, wallet, chainId)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    await env.DB.prepare(
      `INSERT INTO wallet_sync_state (wallet_address, chain_id, sync_source, sync_status, last_error, updated_at)
       VALUES (?, ?, 'infura', 'error', ?, ?)
       ON CONFLICT (wallet_address, chain_id) DO UPDATE SET sync_status = 'error', last_error = excluded.last_error, updated_at = excluded.updated_at`,
    )
      .bind(wallet, chainId, message, now)
      .run()
    throw err
  }
}

/**
 * Syncs every wallet the system knows about on every active chain.
 * `account_wallets` stores a (wallet_address, chain_id) pair per linked
 * wallet — each combination is synced independently. Monitored wallets
 * (alert targets) are only on Base for now; they're added to every active
 * chain's sync queue once multi-chain monitoring is supported.
 *
 * Each wallet×chain pair fails independently so one bad sync doesn't block
 * the rest.
 */
export async function syncAllWallets(env: Env): Promise<void> {
  // Linked account wallets — already keyed by (wallet_address, chain_id)
  const { results: linkedWallets } = await env.DB.prepare(
    `SELECT DISTINCT wallet_address, chain_id FROM account_wallets`,
  ).all<{ wallet_address: string; chain_id: number }>()

  // Monitored wallets for alerts — currently Base-only
  const { results: monitoredWallets } = await env.DB.prepare(
    `SELECT DISTINCT target_wallet AS wallet_address FROM monitored_wallets`,
  ).all<{ wallet_address: string }>()

  // Build a deduplicated set of (wallet, chainId) pairs to sync
  const pairs = new Map<string, { wallet: string; chainId: number }>()
  for (const { wallet_address, chain_id } of linkedWallets) {
    const key = `${wallet_address.toLowerCase()}:${chain_id}`
    pairs.set(key, { wallet: wallet_address.toLowerCase(), chainId: chain_id })
  }
  // Monitored wallets run on Base only (chain_id 8453) for now
  for (const { wallet_address } of monitoredWallets) {
    const key = `${wallet_address.toLowerCase()}:8453`
    pairs.set(key, { wallet: wallet_address.toLowerCase(), chainId: 8453 })
  }

  for (const { wallet, chainId } of pairs.values()) {
    try {
      await syncWalletTransactions(env, wallet, chainId)
    } catch (err) {
      console.error(`Wallet sync failed for ${wallet} on chain ${chainId}:`, err)
    }
    // Small gap between wallets — confirmed in production that a tight
    // back-to-back loop can trip upstream RPC rate limits. The retry/backoff
    // in the transfer fetcher handles transient hits; this spacing keeps the
    // steady-state request rate under the limit.
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}
