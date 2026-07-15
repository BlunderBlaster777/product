import type { Env } from '../types'

interface TokenPnlRow {
  wallet_address: string
  token_address: string
  token_symbol: string | null
  token_name: string | null
  canonical_symbol: string | null
  price_symbol: string | null
  logo_url: string | null
  quantity: number
  average_cost_basis_usd: number | null
  cost_basis_total_usd: number | null
  realized_pnl_usd: number
  unrealized_pnl_usd: number | null
  last_price_usd: number | null
  last_priced_at: number | null
  updated_at: number
}

interface LiquidityPnlRow {
  position_id: string
  wallet_address: string
  chain_id: number
  pool_address: string
  protocol: string
  position_ref: string | null
  position_type: string
  status: string
  token0_symbol: string | null
  token1_symbol: string | null
  token0_address: string
  token1_address: string
  current_position_value_usd: number | null
  current_unclaimed_fees_usd: number | null
  total_deposited_usd: number
  total_withdrawn_usd: number
  total_fees_realized_usd: number
  total_proceeds_usd: number
  total_gas_cost_usd: number
  snapshot_at: number | null
  net_value_usd: number | null
  hodl_benchmark_value_usd: number | null
  impermanent_loss_usd: number | null
  impermanent_loss_pct: number | null
  total_pnl_usd: number | null
  fee_pnl_usd: number | null
  price_pnl_usd: number | null
  token0_amount: number | null
  token1_amount: number | null
  pool_price_token0_in_token1: number | null
  is_in_range: number | null
  price_lower_token0_usd: number | null
  price_upper_token0_usd: number | null
  tick_lower: number | null
  tick_upper: number | null
  fee_or_spacing: number | null
}

function numeric(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}

interface TokenPnlHistoryPoint {
  date: string
  quantity: number
  price_usd: number | null
  market_value_usd: number | null
  cost_basis_usd: number
  unrealized_pnl_usd: number | null
  realized_pnl_usd: number
  total_pnl_usd: number | null
}

function dateOf(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toISOString().slice(0, 10)
}

/** Latest price at or before `dateStr`; null if no price exists yet at that date. */
function priceAt(dates: string[], prices: number[], dateStr: string): number | null {
  let lo = 0
  let hi = dates.length - 1
  let result = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (dates[mid] <= dateStr) {
      result = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return result >= 0 ? prices[result] : null
}

/**
 * Daily PnL time series for one wallet+token, starting the day of the
 * wallet's first transfer in that token and running through today.
 * Replays transfers (quantity), lots (cost acquired), and realized-PnL
 * events (cost disposed + realized PnL) day by day against the existing
 * daily price series — same data the indexer already wrote, just walked
 * forward in time instead of collapsed into a single current snapshot.
 */
export async function getWalletTokenPnlHistory(
  env: Env,
  walletAddress: string,
  tokenAddress: string,
  chainId: number = 8453,
) {
  const wallet = walletAddress.toLowerCase()
  const token = tokenAddress.toLowerCase()

  const [positionRows, transferRows, lotRows, realizedRows] = await Promise.all([
    env.DB.prepare('SELECT token_symbol FROM wallet_token_positions WHERE wallet_address = ? AND token_address = ? AND chain_id = ?')
      .bind(wallet, token, chainId)
      .all<{ token_symbol: string | null }>(),
    env.DB.prepare(
      `SELECT direction, amount_decimal, block_timestamp FROM wallet_token_transfers
       WHERE wallet_address = ? AND token_address = ? AND chain_id = ? AND amount_decimal IS NOT NULL
       ORDER BY block_timestamp ASC`,
    )
      .bind(wallet, token, chainId)
      .all<{ direction: 'in' | 'out'; amount_decimal: number; block_timestamp: number }>(),
    env.DB.prepare(
      `SELECT acquired_at, cost_basis_total_usd FROM wallet_token_lots
       WHERE wallet_address = ? AND token_address = ? AND chain_id = ? ORDER BY acquired_at ASC`,
    )
      .bind(wallet, token, chainId)
      .all<{ acquired_at: number; cost_basis_total_usd: number }>(),
    env.DB.prepare(
      `SELECT disposed_at, cost_basis_usd, realized_pnl_usd FROM wallet_token_realized_pnl
       WHERE wallet_address = ? AND token_address = ? AND chain_id = ? ORDER BY disposed_at ASC`,
    )
      .bind(wallet, token, chainId)
      .all<{ disposed_at: number; cost_basis_usd: number; realized_pnl_usd: number }>(),
  ])

  const transfers = transferRows.results
  if (transfers.length === 0) {
    return { available: false, token_symbol: null, points: [] as TokenPnlHistoryPoint[] }
  }

  let symbol = positionRows.results[0]?.token_symbol ?? null
  if (!symbol) {
    const { results } = await env.DB.prepare(
      `SELECT token_symbol FROM wallet_token_transfers
       WHERE wallet_address = ? AND token_address = ? AND token_symbol IS NOT NULL LIMIT 1`,
    )
      .bind(wallet, token)
      .all<{ token_symbol: string }>()
    symbol = results[0]?.token_symbol ?? null
  }

  let priceDates: string[] = []
  let pricesUsd: number[] = []
  if (symbol) {
    const { results } = await env.PRICE_DB.prepare(
      'SELECT price_date, price_usd FROM token_prices WHERE token_symbol = ? ORDER BY price_date ASC',
    )
      .bind(symbol)
      .all<{ price_date: string; price_usd: number }>()
    priceDates = results.map((r) => r.price_date)
    pricesUsd = results.map((r) => r.price_usd)
  }

  const lots = lotRows.results
  const realized = realizedRows.results

  const firstDate = dateOf(transfers[0].block_timestamp)
  const today = new Date().toISOString().slice(0, 10)

  const points: TokenPnlHistoryPoint[] = []
  let quantity = 0
  let costAcquired = 0
  let costDisposed = 0
  let realizedCum = 0
  let ti = 0
  let li = 0
  let ri = 0

  const cursor = new Date(`${firstDate}T00:00:00Z`)
  const end = new Date(`${today}T00:00:00Z`)
  while (cursor <= end) {
    const day = cursor.toISOString().slice(0, 10)

    while (ti < transfers.length && dateOf(transfers[ti].block_timestamp) <= day) {
      quantity += transfers[ti].direction === 'in' ? transfers[ti].amount_decimal : -transfers[ti].amount_decimal
      ti++
    }
    while (li < lots.length && dateOf(lots[li].acquired_at) <= day) {
      costAcquired += lots[li].cost_basis_total_usd
      li++
    }
    while (ri < realized.length && dateOf(realized[ri].disposed_at) <= day) {
      costDisposed += realized[ri].cost_basis_usd
      realizedCum += realized[ri].realized_pnl_usd
      ri++
    }

    const price = priceAt(priceDates, pricesUsd, day)
    const qty = Math.abs(quantity) < 1e-9 ? 0 : quantity
    const costBasisRemaining = costAcquired - costDisposed
    const marketValue = price != null ? qty * price : null
    const unrealized = marketValue != null ? marketValue - costBasisRemaining : null
    const total = unrealized != null ? unrealized + realizedCum : null

    points.push({
      date: day,
      quantity: qty,
      price_usd: price,
      market_value_usd: marketValue,
      cost_basis_usd: costBasisRemaining,
      unrealized_pnl_usd: unrealized,
      realized_pnl_usd: realizedCum,
      total_pnl_usd: total,
    })

    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }

  return { available: true, token_symbol: symbol, points }
}

export interface TokenLotRow {
  acquired_at: number
  acquisition_tx_hash: string
  amount_acquired: number
  amount_remaining: number
  cost_basis_total_usd: number
  cost_basis_per_unit_usd: number
}

/**
 * FIFO acquisition lots for one wallet+token, oldest first — the same rows
 * getWalletTokenPnlHistory already reads for cost-basis replay, exposed
 * directly here for the tax-style "what did I actually buy and when" view.
 */
export async function getWalletTokenLots(env: Env, walletAddress: string, tokenAddress: string) {
  const wallet = walletAddress.toLowerCase()
  const token = tokenAddress.toLowerCase()

  const { results } = await env.DB.prepare(
    `SELECT acquired_at, acquisition_tx_hash, amount_acquired, amount_remaining,
            cost_basis_total_usd, cost_basis_per_unit_usd
     FROM wallet_token_lots
     WHERE wallet_address = ? AND token_address = ?
     ORDER BY acquired_at ASC`,
  )
    .bind(wallet, token)
    .all<TokenLotRow>()

  return { available: results.length > 0, rows: results }
}

async function getAccountTokenPnlSummary(env: Env, accountId: string) {
  try {
    const { results } = await env.DB.prepare(
      `SELECT COUNT(*) AS position_count,
              SUM(COALESCE(cost_basis_total_usd, 0)) AS cost_basis_total_usd,
              SUM(COALESCE(realized_pnl_usd, 0)) AS realized_pnl_usd,
              SUM(COALESCE(unrealized_pnl_usd, 0)) AS unrealized_pnl_usd,
              SUM(CASE
                    WHEN last_price_usd IS NOT NULL THEN quantity * last_price_usd
                    WHEN cost_basis_total_usd IS NOT NULL AND unrealized_pnl_usd IS NOT NULL THEN cost_basis_total_usd + unrealized_pnl_usd
                    ELSE 0
                  END) AS market_value_usd,
              MAX(updated_at) AS last_updated_at
       FROM wallet_token_positions p
       JOIN account_wallets aw ON aw.wallet_address = p.wallet_address
       WHERE aw.account_id = ?`,
    )
      .bind(accountId)
      .all<{
        position_count: number
        cost_basis_total_usd: number | null
        realized_pnl_usd: number | null
        unrealized_pnl_usd: number | null
        market_value_usd: number | null
        last_updated_at: number | null
      }>()

    const row = results[0]
    return {
      available: true,
      position_count: numeric(row?.position_count),
      cost_basis_total_usd: numeric(row?.cost_basis_total_usd),
      realized_pnl_usd: numeric(row?.realized_pnl_usd),
      unrealized_pnl_usd: numeric(row?.unrealized_pnl_usd),
      market_value_usd: numeric(row?.market_value_usd),
      last_updated_at: row?.last_updated_at ?? null,
    }
  } catch {
    return {
      available: false,
      position_count: 0,
      cost_basis_total_usd: 0,
      realized_pnl_usd: 0,
      unrealized_pnl_usd: 0,
      market_value_usd: 0,
      last_updated_at: null,
    }
  }
}

async function getAccountLiquidityPnlSummary(env: Env, accountId: string) {
  try {
    const { results } = await env.DB.prepare(
      `SELECT COUNT(*) AS position_count,
              SUM(CASE WHEN status = 'open' THEN COALESCE(current_value_usd, 0) ELSE 0 END) AS current_value_usd,
              SUM(CASE WHEN status = 'open' THEN total_pnl_usd END) AS total_pnl_usd,
              SUM(CASE WHEN status = 'open' THEN il_usd END) AS impermanent_loss_usd,
              MAX(last_synced_at) AS last_updated_at
       FROM lp_positions
       WHERE account_id = ?`,
    )
      .bind(accountId)
      .all<{
        position_count: number
        current_value_usd: number | null
        total_pnl_usd: number | null
        impermanent_loss_usd: number | null
        last_updated_at: number | null
      }>()

    const row = results[0]
    return {
      available: true,
      position_count: numeric(row?.position_count),
      current_value_usd: numeric(row?.current_value_usd),
      total_pnl_usd: row?.total_pnl_usd ?? null,
      impermanent_loss_usd: row?.impermanent_loss_usd ?? null,
      last_updated_at: row?.last_updated_at ?? null,
    }
  } catch {
    return {
      available: false,
      position_count: 0,
      current_value_usd: 0,
      total_pnl_usd: null as number | null,
      impermanent_loss_usd: null as number | null,
      last_updated_at: null,
    }
  }
}

export async function getAccountTokenPnl(env: Env, accountId: string) {
  try {
    const { results } = await env.DB.prepare(
      `SELECT p.wallet_address, p.token_address, p.token_symbol,
              COALESCE(p.canonical_symbol, p.token_symbol) AS token_name,
              p.canonical_symbol, p.price_symbol,
              p.quantity, p.average_cost_basis_usd,
              p.cost_basis_total_usd, p.realized_pnl_usd, p.unrealized_pnl_usd,
              p.last_price_usd, p.last_priced_at, p.updated_at
       FROM wallet_token_positions p
       JOIN account_wallets aw ON aw.wallet_address = p.wallet_address
       WHERE aw.account_id = ?
       ORDER BY COALESCE(p.unrealized_pnl_usd, 0) + COALESCE(p.realized_pnl_usd, 0) DESC,
                p.updated_at DESC
       LIMIT 200`,
    )
      .bind(accountId)
      .all<TokenPnlRow>()

    // Enrich with logo_url and display name from asset_metadata (lives in PRICE_DB)
    const tokenAddrs = [...new Set(results.map(r => r.token_address.toLowerCase()))]
    const metaMap = new Map<string, { name: string | null; logo_url: string | null }>()
    if (tokenAddrs.length > 0) {
      const ph = tokenAddrs.map(() => '?').join(',')
      const { results: meta } = await env.PRICE_DB.prepare(
        `SELECT token_address, name, logo_url FROM asset_metadata WHERE lower(token_address) IN (${ph})`,
      ).bind(...tokenAddrs).all<{ token_address: string; name: string | null; logo_url: string | null }>()
      for (const m of meta) metaMap.set(m.token_address.toLowerCase(), m)
    }

    return {
      available: true,
      rows: results.map((row) => {
        const m = metaMap.get(row.token_address.toLowerCase())
        return {
          ...row,
          token_name: m?.name ?? row.token_name,
          logo_url: m?.logo_url ?? null,
          quantity: numeric(row.quantity),
          average_cost_basis_usd: row.average_cost_basis_usd,
          cost_basis_total_usd: row.cost_basis_total_usd,
          realized_pnl_usd: numeric(row.realized_pnl_usd),
          unrealized_pnl_usd: row.unrealized_pnl_usd,
          last_price_usd: row.last_price_usd,
          market_value_usd:
            row.last_price_usd != null
              ? numeric(row.quantity) * numeric(row.last_price_usd)
              : row.cost_basis_total_usd != null && row.unrealized_pnl_usd != null
                ? numeric(row.cost_basis_total_usd) + numeric(row.unrealized_pnl_usd)
                : null,
        }
      }),
      summary: await getAccountTokenPnlSummary(env, accountId),
    }
  } catch {
    return {
      available: false,
      rows: [],
      summary: await getAccountTokenPnlSummary(env, accountId),
    }
  }
}

export async function getAccountLiquidityPnl(env: Env, accountId: string) {
  try {
    const { results } = await env.DB.prepare(
      `SELECT id AS position_id,
              wallet_address,
              chain_id,
              pool_address,
              protocol,
              position_ref,
              position_type,
              status,
              token0_symbol,
              token1_symbol,
              token0_address,
              token1_address,
              current_value_usd        AS current_position_value_usd,
              unclaimed_fees_usd       AS current_unclaimed_fees_usd,
              total_deposited_usd,
              total_withdrawn_usd,
              total_fees_collected_usd AS total_fees_realized_usd,
              total_withdrawn_usd + total_fees_collected_usd AS total_proceeds_usd,
              0                        AS total_gas_cost_usd,
              last_synced_at           AS snapshot_at,
              current_value_usd        AS net_value_usd,
              hodl_value_usd           AS hodl_benchmark_value_usd,
              il_usd                   AS impermanent_loss_usd,
              il_pct                   AS impermanent_loss_pct,
              total_pnl_usd,
              fee_pnl_usd,
              NULL                     AS price_pnl_usd,
              current_token0_amount    AS token0_amount,
              current_token1_amount    AS token1_amount,
              pool_price_token0        AS pool_price_token0_in_token1,
              is_in_range,
              price_lower_usd          AS price_lower_token0_usd,
              price_upper_usd          AS price_upper_token0_usd,
              tick_lower,
              tick_upper,
              fee_or_spacing
       FROM lp_positions
       WHERE account_id = ?
       ORDER BY COALESCE(total_pnl_usd, 0) DESC,
                COALESCE(last_synced_at, updated_at) DESC
       LIMIT 200`,
    )
      .bind(accountId)
      .all<LiquidityPnlRow>()

    return {
      available: true,
      rows: results.map((row) => {
        const isOpen = row.status === 'open'
        return {
          ...row,
          current_position_value_usd: row.current_position_value_usd,
          current_unclaimed_fees_usd: row.current_unclaimed_fees_usd,
          total_deposited_usd: numeric(row.total_deposited_usd),
          total_withdrawn_usd: numeric(row.total_withdrawn_usd),
          total_fees_realized_usd: numeric(row.total_fees_realized_usd),
          total_gas_cost_usd: numeric(row.total_gas_cost_usd),
          net_value_usd: row.net_value_usd,
          // PnL from events is valid for both open and closed positions
          total_pnl_usd: row.total_pnl_usd,
          fee_pnl_usd: row.fee_pnl_usd,
          price_pnl_usd: row.price_pnl_usd,
          // Live-price-dependent fields only meaningful while position is open
          hodl_benchmark_value_usd: isOpen ? row.hodl_benchmark_value_usd : null,
          impermanent_loss_usd: isOpen ? row.impermanent_loss_usd : null,
          impermanent_loss_pct: isOpen ? row.impermanent_loss_pct : null,
          token0_amount: isOpen ? row.token0_amount : 0,
          token1_amount: isOpen ? row.token1_amount : 0,
          pool_price_token0_in_token1: isOpen ? row.pool_price_token0_in_token1 : null,
          is_in_range: isOpen ? (row.is_in_range != null ? Boolean(row.is_in_range) : null) : null,
          price_lower_token0_usd: isOpen ? row.price_lower_token0_usd : null,
          price_upper_token0_usd: isOpen ? row.price_upper_token0_usd : null,
        }
      }),
      summary: await getAccountLiquidityPnlSummary(env, accountId),
    }
  } catch {
    return {
      available: false,
      rows: [],
      summary: await getAccountLiquidityPnlSummary(env, accountId),
    }
  }
}

interface LiquidityPositionSnapshotPoint {
  snapshot_at: number
  position_value_usd: number | null
  hodl_benchmark_value_usd: number | null
  impermanent_loss_usd: number | null
  total_pnl_usd: number | null
}

interface LiquidityPositionEventRow {
  tx_hash: string
  block_timestamp: number
  event_type: string
  token0_delta: number | null
  token1_delta: number | null
  gross_value_usd: number | null
  fee_value_usd: number | null
}

/**
 * Detail-page data for a single LP/CL position — value-over-time snapshots
 * plus the underlying deposit/withdraw/fee events. Scoped by accountId so
 * one account can't pull another's position by guessing a position_id.
 */
export async function getAccountLiquidityPositionHistory(env: Env, accountId: string, positionId: string) {
  const { results: ownerCheck } = await env.DB.prepare(
    `SELECT id, status, current_value_usd AS current_position_value_usd
     FROM lp_positions
     WHERE id = ? AND account_id = ?`,
  )
    .bind(positionId, accountId)
    .all<{ id: string; status: string; current_position_value_usd: number | null }>()

  if (ownerCheck.length === 0) {
    return { available: false, points: [], events: [] }
  }

  const { results: rawPoints } = await env.DB.prepare(
    `SELECT created_at AS snapshot_at,
            current_value_usd AS position_value_usd,
            hodl_value_usd AS hodl_benchmark_value_usd,
            il_usd AS impermanent_loss_usd,
            total_pnl_usd
     FROM lp_snapshots
     WHERE position_id = ?
     ORDER BY snapshot_date ASC`,
  )
    .bind(positionId)
    .all<LiquidityPositionSnapshotPoint>()

  const points = rawPoints

  const { results: rawEvents } = await env.DB.prepare(
    `SELECT tx_hash, block_timestamp, event_type,
            token0_amount AS token0_delta,
            token1_amount AS token1_delta,
            value_usd AS gross_value_usd,
            CASE WHEN event_type = 'collect' THEN value_usd ELSE 0 END AS fee_value_usd
     FROM lp_events
     WHERE position_id = ?
     ORDER BY block_timestamp DESC
     LIMIT 100`,
  )
    .bind(positionId)
    .all<LiquidityPositionEventRow>()

  const events = rawEvents

  const isClosedPosition = ownerCheck[0].status !== 'open' || numeric(ownerCheck[0].current_position_value_usd) <= 0
  if (isClosedPosition) {
    const latestPoint = points[points.length - 1]
    const currentSnapshotAt = Math.floor(Date.now() / 1000)
    if (!latestPoint || numeric(latestPoint.position_value_usd) > 0) {
      points.push({
        snapshot_at: Math.max(currentSnapshotAt, (latestPoint?.snapshot_at ?? 0) + 1),
        position_value_usd: 0,
        hodl_benchmark_value_usd: null,
        impermanent_loss_usd: null,
        total_pnl_usd: null,
      })
    }
  }

  return { available: true, points, events }
}

export async function getAccountDashboard(env: Env, accountId: string) {
  const tokenPnl = await getAccountTokenPnlSummary(env, accountId)
  const liquidityPnl = await getAccountLiquidityPnlSummary(env, accountId)

  const { results: kvRows } = await env.DB.prepare(
    `SELECT value FROM system_kv WHERE key = 'usage_alert' LIMIT 1`,
  ).all<{ value: string }>()
  const systemAlert = kvRows[0]?.value ?? null

  const { results: monitoredWallets } = await env.DB.prepare(
    `SELECT id, user_wallet, target_wallet, account_id, chain_id, created_at
     FROM monitored_wallets
     WHERE account_id = ?
     ORDER BY created_at DESC`,
  )
    .bind(accountId)
    .all<{
      id: string
      user_wallet: string
      target_wallet: string
      account_id: string | null
      chain_id: number
      created_at: number
    }>()

  const { results: latestProtocolPositions } = await env.DB.prepare(
    `SELECT mw.id AS monitored_wallet_id,
            mw.target_wallet,
            ps.protocol,
            ps.health_factor,
            ps.collateral_usd,
            ps.debt_usd,
            ps.snapshot_at
     FROM monitored_wallets mw
     JOIN protocol_snapshots ps ON ps.wallet_address = mw.target_wallet
     WHERE mw.account_id = ?
       AND ps.snapshot_at = (
         SELECT MAX(ps2.snapshot_at)
         FROM protocol_snapshots ps2
         WHERE ps2.wallet_address = ps.wallet_address
           AND ps2.protocol = ps.protocol
       )
     ORDER BY ps.snapshot_at DESC
     LIMIT 50`,
  )
    .bind(accountId)
    .all<{
      monitored_wallet_id: string
      target_wallet: string
      protocol: string
      health_factor: number | null
      collateral_usd: number | null
      debt_usd: number | null
      snapshot_at: number
    }>()

  const { results: recentAlerts } = await env.DB.prepare(
    `SELECT ah.id,
            mw.target_wallet,
            ar.protocol,
            ar.alert_type,
            ar.severity,
            ar.threshold_value,
            ah.value_at_trigger,
            ah.delivered_via,
            ah.triggered_at
     FROM alert_history ah
     JOIN alert_rules ar ON ar.id = ah.alert_rule_id
     JOIN monitored_wallets mw ON mw.id = ar.monitored_wallet_id
     WHERE mw.account_id = ?
     ORDER BY ah.triggered_at DESC
     LIMIT 20`,
  )
    .bind(accountId)
    .all<{
      id: string
      target_wallet: string
      protocol: string
      alert_type: string
      severity: string
      threshold_value: number
      value_at_trigger: number | null
      delivered_via: string | null
      triggered_at: number
    }>()

  const { results: walletSyncState } = await env.DB.prepare(
    `SELECT aw.wallet_address,
            ss.last_synced_block,
            ss.sync_status,
            ss.last_synced_at,
            ss.last_error
     FROM account_wallets aw
     LEFT JOIN wallet_sync_state ss
       ON ss.wallet_address = aw.wallet_address AND ss.chain_id = 8453
     WHERE aw.account_id = ?
     ORDER BY aw.created_at ASC`,
  )
    .bind(accountId)
    .all<{
      wallet_address: string
      last_synced_block: number | null
      sync_status: string | null
      last_synced_at: number | null
      last_error: string | null
    }>()

  // Single combined PnL number: token unrealized + token realized + LP total PnL.
  // LP total already includes unclaimed fees + realized fees + withdrawn - deposited.
  // Only non-null when both sides have enough data to be meaningful.
  const tokenTotalPnl =
    tokenPnl.available
      ? tokenPnl.unrealized_pnl_usd + tokenPnl.realized_pnl_usd
      : null
  const combinedTotalPnlUsd =
    tokenTotalPnl != null || liquidityPnl.total_pnl_usd != null
      ? (tokenTotalPnl ?? 0) + (liquidityPnl.total_pnl_usd ?? 0)
      : null

  return {
    system_alert: systemAlert,
    monitored_wallets: monitoredWallets,
    latest_protocol_positions: latestProtocolPositions,
    recent_alerts: recentAlerts,
    wallets: walletSyncState,
    pnl_overview: {
      token_positions: tokenPnl,
      liquidity_positions: liquidityPnl,
      combined_total_pnl_usd: combinedTotalPnlUsd,
      last_updated_at:
        Math.max(
          numeric(tokenPnl.last_updated_at),
          numeric(liquidityPnl.last_updated_at),
        ) || null,
    },
  }
}

/**
 * Records today's total portfolio value (token holdings + LP positions) for
 * every account that has at least one linked wallet. Runs from the daily
 * price-update cron, one grouped query per side rather than per-account, so
 * cost doesn't scale with account count. INSERT OR REPLACE on
 * (account_id, snapshot_date) means re-running later the same day just
 * refreshes today's row — history before today never changes.
 */
export async function recordDailyPortfolioSnapshots(env: Env): Promise<void> {
  const { results: tokenValues } = await env.DB.prepare(
    `SELECT aw.account_id,
            SUM(CASE
                  WHEN p.last_price_usd IS NOT NULL THEN p.quantity * p.last_price_usd
                  WHEN p.cost_basis_total_usd IS NOT NULL AND p.unrealized_pnl_usd IS NOT NULL THEN p.cost_basis_total_usd + p.unrealized_pnl_usd
                  ELSE 0
                END) AS token_value_usd
     FROM account_wallets aw
     LEFT JOIN wallet_token_positions p ON p.wallet_address = aw.wallet_address
     GROUP BY aw.account_id`,
  ).all<{ account_id: string; token_value_usd: number | null }>()

  const { results: liquidityValues } = await env.DB.prepare(
    `SELECT account_id, SUM(COALESCE(current_value_usd, 0)) AS lp_value_usd
     FROM lp_positions
     WHERE account_id IS NOT NULL AND status = 'open'
     GROUP BY account_id`,
  ).all<{ account_id: string; lp_value_usd: number | null }>()

  const totalByAccount = new Map<string, number>()
  for (const row of tokenValues) totalByAccount.set(row.account_id, numeric(row.token_value_usd))
  for (const row of liquidityValues) {
    totalByAccount.set(row.account_id, (totalByAccount.get(row.account_id) ?? 0) + numeric(row.lp_value_usd))
  }

  if (totalByAccount.size === 0) return

  const today = new Date().toISOString().slice(0, 10)
  const statements = Array.from(totalByAccount.entries())
    .filter(([, totalValueUsd]) => totalValueUsd > 0)
    .map(([accountId, totalValueUsd]) =>
      env.DB.prepare(
        `INSERT INTO account_portfolio_snapshots (account_id, snapshot_date, total_value_usd)
         VALUES (?, ?, ?)
         ON CONFLICT (account_id, snapshot_date) DO UPDATE SET total_value_usd = excluded.total_value_usd`,
      ).bind(accountId, today, totalValueUsd),
    )

  if (statements.length === 0) return

  const CHUNK = 80
  for (let i = 0; i < statements.length; i += CHUNK) {
    await env.DB.batch(statements.slice(i, i + CHUNK))
  }
}

/**
 * Single-account version of recordDailyPortfolioSnapshots, called right
 * after a manual sync completes. Without this, a newly-linked wallet's
 * first portfolio-value point is whatever the last cron tick happened to
 * record (often $0, from before the wallet had any synced positions) —
 * up to 5 minutes of a misleading "$0 portfolio" chart next to stat cards
 * already showing the real total. This makes today's snapshot correct
 * immediately instead of waiting for the next cron tick to overwrite it.
 */
export async function recordPortfolioSnapshotForAccount(env: Env, accountId: string): Promise<void> {
  const { results } = await env.DB.prepare(
    `SELECT
       (SELECT SUM(CASE
                     WHEN p.last_price_usd IS NOT NULL THEN p.quantity * p.last_price_usd
                     WHEN p.cost_basis_total_usd IS NOT NULL AND p.unrealized_pnl_usd IS NOT NULL THEN p.cost_basis_total_usd + p.unrealized_pnl_usd
                     ELSE 0
                   END)
        FROM account_wallets aw
        LEFT JOIN wallet_token_positions p ON p.wallet_address = aw.wallet_address
        WHERE aw.account_id = ?) AS token_value_usd,
       (SELECT SUM(COALESCE(current_value_usd, 0))
        FROM lp_positions
        WHERE account_id = ? AND status = 'open') AS lp_value_usd`,
  )
    .bind(accountId, accountId)
    .all<{ token_value_usd: number | null; lp_value_usd: number | null }>()

  const row = results[0]
  const totalValueUsd = numeric(row?.token_value_usd) + numeric(row?.lp_value_usd)
  if (totalValueUsd <= 0) return

  const today = new Date().toISOString().slice(0, 10)

  await env.DB.prepare(
    `INSERT INTO account_portfolio_snapshots (account_id, snapshot_date, total_value_usd)
     VALUES (?, ?, ?)
     ON CONFLICT (account_id, snapshot_date) DO UPDATE SET total_value_usd = excluded.total_value_usd`,
  )
    .bind(accountId, today, totalValueUsd)
    .run()
}

/**
 * Portfolio value history combining two sources:
 * - account_portfolio_snapshots: forward-tracking daily snapshots (includes LP value)
 * - wallet_token_lots + token_prices: backfilled synthetic points from transaction history
 *
 * For dates where a snapshot exists we use the snapshot (it includes LP value).
 * For older dates (before the first snapshot) we reconstruct token-only value from lots.
 */
export async function getAccountPortfolioHistory(env: Env, accountId: string) {
  // 1. Forward-tracking snapshots
  const { results: snapshots } = await env.DB.prepare(
    `SELECT snapshot_date, total_value_usd
     FROM account_portfolio_snapshots
     WHERE account_id = ?
     ORDER BY snapshot_date ASC`,
  )
    .bind(accountId)
    .all<{ snapshot_date: string; total_value_usd: number }>()

  const snapshotByDate = new Map(snapshots.map((s) => [s.snapshot_date, s.total_value_usd]))
  const firstSnapshotDate = snapshots[0]?.snapshot_date ?? null

  // 2. Lots for account's wallets — gives us acquisition events with token_symbol
  const { results: lots } = await env.DB.prepare(
    `SELECT l.token_symbol, l.acquired_at, l.amount_acquired
     FROM wallet_token_lots l
     JOIN account_wallets aw ON l.wallet_address = aw.wallet_address AND l.chain_id = aw.chain_id
     WHERE aw.account_id = ?
     ORDER BY l.acquired_at ASC`,
  )
    .bind(accountId)
    .all<{ token_symbol: string; acquired_at: number; amount_acquired: number }>()

  // 3. Disposals for account's wallets
  const { results: disposals } = await env.DB.prepare(
    `SELECT r.token_symbol, r.disposed_at, r.amount_disposed
     FROM wallet_token_realized_pnl r
     JOIN account_wallets aw ON r.wallet_address = aw.wallet_address AND r.chain_id = aw.chain_id
     WHERE aw.account_id = ?
     ORDER BY r.disposed_at ASC`,
  )
    .bind(accountId)
    .all<{ token_symbol: string; disposed_at: number; amount_disposed: number }>()

  // 4. price_symbol mapping from wallet_token_positions (token_symbol → price_symbol)
  const { results: positions } = await env.DB.prepare(
    `SELECT DISTINCT p.token_symbol, p.price_symbol
     FROM wallet_token_positions p
     JOIN account_wallets aw ON p.wallet_address = aw.wallet_address AND p.chain_id = aw.chain_id
     WHERE aw.account_id = ? AND p.price_symbol IS NOT NULL`,
  )
    .bind(accountId)
    .all<{ token_symbol: string; price_symbol: string }>()

  const symbolToPriceSymbol = new Map(positions.map((p) => [p.token_symbol, p.price_symbol]))

  if (lots.length === 0) {
    // No transaction history — return snapshots only
    const latest = snapshots[snapshots.length - 1] ?? null
    const previous = snapshots[snapshots.length - 2] ?? null
    const pctChange =
      latest && previous && previous.total_value_usd !== 0
        ? ((latest.total_value_usd - previous.total_value_usd) / previous.total_value_usd) * 100
        : null
    return { available: true, points: snapshots, latest_value_usd: latest?.total_value_usd ?? null, pct_change: pctChange }
  }

  // Determine backfill date range: earliest lot → day before first snapshot (or today)
  const earliestLotDate = new Date(lots[0].acquired_at * 1000).toISOString().slice(0, 10)
  const backfillEndDate = firstSnapshotDate
    ? (() => { const d = new Date(firstSnapshotDate); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10) })()
    : new Date().toISOString().slice(0, 10)

  if (earliestLotDate > backfillEndDate) {
    // Snapshots already cover the whole period
    const latest = snapshots[snapshots.length - 1] ?? null
    const previous = snapshots[snapshots.length - 2] ?? null
    const pctChange =
      latest && previous && previous.total_value_usd !== 0
        ? ((latest.total_value_usd - previous.total_value_usd) / previous.total_value_usd) * 100
        : null
    return { available: true, points: snapshots, latest_value_usd: latest?.total_value_usd ?? null, pct_change: pctChange }
  }

  // 5. Fetch price history for each unique price_symbol in the backfill range
  const uniquePriceSymbols = [...new Set(
    lots
      .map((l) => symbolToPriceSymbol.get(l.token_symbol))
      .filter((s): s is string => s != null),
  )]

  const pricesBySymbolDate = new Map<string, Map<string, number>>()
  for (const sym of uniquePriceSymbols) {
    const { results: prices } = await env.PRICE_DB.prepare(
      `SELECT price_date, price_usd FROM token_prices
       WHERE token_symbol = ? AND price_date >= ? AND price_date <= ?
       ORDER BY price_date ASC`,
    )
      .bind(sym, earliestLotDate, backfillEndDate)
      .all<{ price_date: string; price_usd: number }>()
    const byDate = new Map(prices.map((p) => [p.price_date, p.price_usd]))
    pricesBySymbolDate.set(sym, byDate)
  }

  // 6. Build per-day token quantities — running totals updated as we walk through time
  // Group acquisitions and disposals by date
  const acqByDate = new Map<string, Map<string, number>>() // date → symbol → qty
  for (const lot of lots) {
    const date = new Date(lot.acquired_at * 1000).toISOString().slice(0, 10)
    if (date > backfillEndDate) continue
    if (!acqByDate.has(date)) acqByDate.set(date, new Map())
    const m = acqByDate.get(date)!
    m.set(lot.token_symbol, (m.get(lot.token_symbol) ?? 0) + lot.amount_acquired)
  }

  const dispByDate = new Map<string, Map<string, number>>() // date → symbol → qty disposed
  for (const d of disposals) {
    const date = new Date(d.disposed_at * 1000).toISOString().slice(0, 10)
    if (date > backfillEndDate) continue
    if (!dispByDate.has(date)) dispByDate.set(date, new Map())
    const m = dispByDate.get(date)!
    m.set(d.token_symbol, (m.get(d.token_symbol) ?? 0) + d.amount_disposed)
  }

  // Walk date range, accumulate running quantities, compute daily value
  const backfillPoints: { snapshot_date: string; total_value_usd: number }[] = []
  const runningQty = new Map<string, number>() // symbol → current quantity
  let lastKnownPrice = new Map<string, number>() // fill forward prices

  let cursor = new Date(earliestLotDate + 'T00:00:00Z')
  const end = new Date(backfillEndDate + 'T00:00:00Z')

  while (cursor <= end) {
    const dateStr = cursor.toISOString().slice(0, 10)

    // Apply acquisitions
    const acqs = acqByDate.get(dateStr)
    if (acqs) {
      for (const [sym, qty] of acqs) runningQty.set(sym, (runningQty.get(sym) ?? 0) + qty)
    }

    // Apply disposals
    const disps = dispByDate.get(dateStr)
    if (disps) {
      for (const [sym, qty] of disps) runningQty.set(sym, Math.max(0, (runningQty.get(sym) ?? 0) - qty))
    }

    // Update known prices for today
    for (const [sym, byDate] of pricesBySymbolDate) {
      const price = byDate.get(dateStr)
      if (price != null) lastKnownPrice.set(sym, price)
    }

    // Compute total value using fill-forward prices
    let totalValue = 0
    let hasPriced = false
    for (const [tokenSym, qty] of runningQty) {
      if (qty <= 0) continue
      const priceSym = symbolToPriceSymbol.get(tokenSym)
      if (!priceSym) continue
      const price = lastKnownPrice.get(priceSym)
      if (price == null) continue
      totalValue += qty * price
      hasPriced = true
    }

    if (hasPriced) {
      backfillPoints.push({ snapshot_date: dateStr, total_value_usd: totalValue })
    }

    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }

  // 7. Merge: backfill points first, then snapshots (snapshots win on overlap).
  // Drop backfill points that are suspiciously near-zero — these happen when tokens
  // were deposited into an LP on that day and left the wallet. The snapshot-based
  // data (which includes LP value) supersedes them once available.
  const DUST_THRESHOLD = 1.0
  const allByDate = new Map<string, number>()
  for (const p of backfillPoints) {
    if (p.total_value_usd >= DUST_THRESHOLD) allByDate.set(p.snapshot_date, p.total_value_usd)
  }
  for (const [date, val] of snapshotByDate) allByDate.set(date, val)

  // 7.5. Drop isolated backfill points.
  // A backfill point with no neighbouring data within 3 days on either side creates a
  // misleading spike on the chart — one dot, then a long gap, then the real data begins.
  // Snapshots are authoritative and are not dropped; only token-backfill points are.
  const ISOLATION_DAYS = 3
  const allDates = [...allByDate.keys()].sort()
  for (const dateStr of allDates) {
    // Skip snapshot dates — never drop those
    if (snapshotByDate.has(dateStr)) continue
    // Check whether any other date exists within ±ISOLATION_DAYS
    const ms = new Date(dateStr + 'T00:00:00Z').getTime()
    const hasNeighbour = allDates.some((d) => {
      if (d === dateStr) return false
      const diff = Math.abs(new Date(d + 'T00:00:00Z').getTime() - ms) / 86_400_000
      return diff <= ISOLATION_DAYS
    })
    if (!hasNeighbour) allByDate.delete(dateStr)
  }

  const merged = [...allByDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([snapshot_date, total_value_usd]) => ({ snapshot_date, total_value_usd }))

  const latest = merged[merged.length - 1] ?? null
  const previous = merged[merged.length - 2] ?? null
  const pctChange =
    latest && previous && previous.total_value_usd !== 0
      ? ((latest.total_value_usd - previous.total_value_usd) / previous.total_value_usd) * 100
      : null

  return {
    available: true,
    points: merged,
    latest_value_usd: latest?.total_value_usd ?? null,
    pct_change: pctChange,
  }
}