import { getAavePosition } from '../fetchers/aave'
import { getMorphoPositions } from '../fetchers/morpho'
import type { Env } from '../types'

/**
 * Runs on every cron tick. Reads all distinct target wallets from
 * monitored_wallets, fetches their current positions from Aave and Morpho,
 * and writes a snapshot row for each protocol that has an active position.
 *
 * Bails out early if no alert rules exist — no rules means no one is waiting
 * for an alert, so snapshotting every 5 minutes would just burn D1 row reads
 * for nothing.
 */
export async function snapshotAllWallets(env: Env): Promise<void> {
  const { results: ruleCheck } = await env.DB.prepare(
    'SELECT 1 FROM alert_rules LIMIT 1',
  ).all()
  if (ruleCheck.length === 0) {
    console.log('[snapshot] no alert rules — skipping')
    return
  }

  const { results } = await env.DB.prepare(
    'SELECT DISTINCT target_wallet FROM monitored_wallets',
  ).all<{ target_wallet: string }>()

  for (const { target_wallet: wallet } of results) {
    await Promise.allSettled([
      snapshotAave(wallet, env),
      snapshotMorpho(wallet, env),
    ])
  }
}

async function snapshotAave(wallet: string, env: Env): Promise<void> {
  const pos = await getAavePosition(wallet as `0x${string}`, env)
  if (!pos.hasPosition) return

  await env.DB.prepare(
    `INSERT INTO protocol_snapshots
       (wallet_address, protocol, chain_id, health_factor, collateral_usd, debt_usd)
     VALUES (?, 'aave', 8453, ?, ?, ?)`,
  )
    .bind(wallet, pos.healthFactor, pos.collateralUsd, pos.debtUsd)
    .run()
}

async function snapshotMorpho(wallet: string, env: Env): Promise<void> {
  const positions = await getMorphoPositions(wallet)
  for (const pos of positions) {
    await env.DB.prepare(
      `INSERT INTO protocol_snapshots
         (wallet_address, protocol, chain_id, health_factor)
       VALUES (?, 'morpho', 8453, ?)`,
    )
      .bind(wallet, pos.healthFactor)
      .run()
  }
}
