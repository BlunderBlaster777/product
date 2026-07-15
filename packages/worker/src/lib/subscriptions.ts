import type { Env, PlanCode, SubscriptionPlan } from '../types'

const DEFAULT_PLANS: Record<PlanCode, SubscriptionPlan> = {
  free: {
    code: 'free',
    name: 'Free',
    priceUsdc: 0,
    billingPeriodDays: 30,
    walletLimit: 1,
    historyDays: 30,
    syncIntervalMinutes: 1440,
    alertsEnabled: false,
    fullPnlEnabled: false,
    exportsEnabled: false,
    advancedAnalyticsEnabled: false,
    featureFlagsJson: '{"holdings":true,"portfolio_value":true,"limited_pnl":true}',
  },
  pro: {
    code: 'pro',
    name: 'Pro',
    priceUsdc: 15,
    billingPeriodDays: 30,
    walletLimit: 5,
    historyDays: 3650,
    syncIntervalMinutes: 60,
    alertsEnabled: true,
    fullPnlEnabled: true,
    exportsEnabled: true,
    advancedAnalyticsEnabled: false,
    featureFlagsJson: '{"holdings":true,"portfolio_value":true,"full_pnl":true,"exports":true,"alerts":true}',
  },
  max: {
    code: 'max',
    name: 'Max',
    priceUsdc: 45,
    billingPeriodDays: 30,
    walletLimit: 20,
    historyDays: 3650,
    syncIntervalMinutes: 15,
    alertsEnabled: true,
    fullPnlEnabled: true,
    exportsEnabled: true,
    advancedAnalyticsEnabled: true,
    featureFlagsJson: '{"holdings":true,"portfolio_value":true,"full_pnl":true,"exports":true,"alerts":true,"advanced_analytics":true}',
  },
}

interface SubscriptionPlanRow {
  code: PlanCode
  name: string
  price_usdc: number
  billing_period_days: number
  wallet_limit: number
  history_days: number
  sync_interval_minutes: number
  alerts_enabled: number
  full_pnl_enabled: number
  exports_enabled: number
  advanced_analytics_enabled: number
  feature_flags_json: string | null
}

function mapPlanRow(row: SubscriptionPlanRow): SubscriptionPlan {
  return {
    code: row.code,
    name: row.name,
    priceUsdc: row.price_usdc,
    billingPeriodDays: row.billing_period_days,
    walletLimit: row.wallet_limit,
    historyDays: row.history_days,
    syncIntervalMinutes: row.sync_interval_minutes,
    alertsEnabled: Boolean(row.alerts_enabled),
    fullPnlEnabled: Boolean(row.full_pnl_enabled),
    exportsEnabled: Boolean(row.exports_enabled),
    advancedAnalyticsEnabled: Boolean(row.advanced_analytics_enabled),
    featureFlagsJson: row.feature_flags_json,
  }
}

export async function listSubscriptionPlans(env: Env): Promise<SubscriptionPlan[]> {
  try {
    const { results } = await env.DB.prepare(
      `SELECT code, name, price_usdc, billing_period_days, wallet_limit,
              history_days, sync_interval_minutes, alerts_enabled,
              full_pnl_enabled, exports_enabled, advanced_analytics_enabled,
              feature_flags_json
       FROM subscription_plans
       ORDER BY price_usdc ASC`,
    ).all<SubscriptionPlanRow>()

    if (!results.length) return Object.values(DEFAULT_PLANS)
    return results.map(mapPlanRow)
  } catch {
    return Object.values(DEFAULT_PLANS)
  }
}

export async function getSubscriptionPlan(env: Env, code: PlanCode): Promise<SubscriptionPlan> {
  try {
    const { results } = await env.DB.prepare(
      `SELECT code, name, price_usdc, billing_period_days, wallet_limit,
              history_days, sync_interval_minutes, alerts_enabled,
              full_pnl_enabled, exports_enabled, advanced_analytics_enabled,
              feature_flags_json
       FROM subscription_plans
       WHERE code = ?
       LIMIT 1`,
    )
      .bind(code)
      .all<SubscriptionPlanRow>()

    return results[0] ? mapPlanRow(results[0]) : DEFAULT_PLANS[code]
  } catch {
    return DEFAULT_PLANS[code]
  }
}

export async function getEffectivePlanCode(
  env: Env,
  accountOrWalletId: string,
  now = Math.floor(Date.now() / 1000),
): Promise<PlanCode> {
  const isWalletAddress = accountOrWalletId.startsWith('0x')

  try {
    const { results: activeSubscriptions } = await env.DB.prepare(
      `SELECT plan_code
       FROM user_subscriptions
       WHERE (account_id = ? OR user_wallet = ?)
         AND status IN ('active', 'grace')
         AND (current_period_end IS NULL OR current_period_end >= ?)
       ORDER BY COALESCE(current_period_end, 32503680000) DESC, updated_at DESC
       LIMIT 1`,
    )
      .bind(accountOrWalletId, accountOrWalletId, now)
      .all<{ plan_code: PlanCode }>()

    if (activeSubscriptions[0]?.plan_code) {
      return activeSubscriptions[0].plan_code
    }
  } catch {
    // Fall back to free if the subscription tables are unavailable.
  }

  if (!isWalletAddress) {
    const { results: walletRows } = await env.DB.prepare(
      `SELECT wallet_address
       FROM account_wallets
       WHERE account_id = ?
       ORDER BY is_primary DESC, created_at ASC
       LIMIT 1`,
    )
      .bind(accountOrWalletId)
      .all<{ wallet_address: string }>()

    if (!walletRows.length) return 'free'
    accountOrWalletId = walletRows[0].wallet_address
  }

  return 'free'
}

export async function getEffectivePlan(env: Env, accountOrWalletId: string): Promise<SubscriptionPlan> {
  const code = await getEffectivePlanCode(env, accountOrWalletId)
  return getSubscriptionPlan(env, code)
}