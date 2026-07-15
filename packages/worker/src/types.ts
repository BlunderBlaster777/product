/**
 * Shared types for the worker. `Env` is the set of bindings injected by the
 * Workers runtime — D1, plain vars (wrangler.toml [vars]) and secrets
 * (`wrangler secret put`). Defined here rather than in index.ts so services can
 * import it without a circular dependency back to the entry point.
 */
export interface Env {
  // D1 bindings — split by concern to avoid wallet-indexing writes competing
  // with price reads for Cloudflare D1 daily quota.
  /** User data: accounts, wallets, positions, alerts, subscriptions */
  DB: D1Database
  /** Market/price data: tokens, token_prices, asset_metadata, pools */
  PRICE_DB: D1Database

  // ── RPC URLs — Base (8453) ────────────────────────────────────────────────
  // Plain var (wrangler.toml [vars]) — public Base RPC fallback.
  BASE_RPC_URL: string
  // Secrets set via: wrangler secret put ALCHEMY_BASE_RPC_URL
  ALCHEMY_BASE_RPC_URL?: string
  INFURA_BASE_RPC_URL?: string

  // ── RPC URLs — Ethereum mainnet (1) ───────────────────────────────────────
  ETH_RPC_URL?: string
  ALCHEMY_ETH_RPC_URL?: string
  INFURA_ETH_RPC_URL?: string

  // ── RPC URLs — Arbitrum One (42161) ───────────────────────────────────────
  ARBITRUM_RPC_URL?: string
  ALCHEMY_ARBITRUM_RPC_URL?: string
  INFURA_ARBITRUM_RPC_URL?: string

  // ── RPC URLs — Optimism (10) ───────────────────────────────────────────────
  OPTIMISM_RPC_URL?: string
  ALCHEMY_OPTIMISM_RPC_URL?: string
  INFURA_OPTIMISM_RPC_URL?: string

  // ── RPC URLs — Polygon PoS (137) ──────────────────────────────────────────
  POLYGON_RPC_URL?: string
  ALCHEMY_POLYGON_RPC_URL?: string
  INFURA_POLYGON_RPC_URL?: string

  // Secrets — Resend (email)
  RESEND_API_KEY: string
  FROM_EMAIL: string

  // Secret — Telegram bot (replaces SMS for instant alerts)
  TELEGRAM_BOT_TOKEN: string

  // Secret — Slack incoming webhook (internal test/ops channel, optional)
  SLACK_WEBHOOK_URL?: string

  // Secret — CoinGecko Pro (no longer used; prices now come from DexScreener free API)
  COINGECKO_API_KEY?: string

  // Secret — base32 TOTP seed protecting every operator-only endpoint (alert
  // rules, positions/alerts-by-wallet, the manual cron trigger). The caller
  // must supply the current 60s-rotating
  // code (x-api-code header), not this value directly — see lib/totp.ts.
  API_SECRET: string

  // Phase 2 (subscriptions)
  SUBSCRIPTION_CONTRACT_ADDRESS?: string

  // Public app URL used in email flows like password reset.
  APP_BASE_URL?: string

  // For the D1 usage monitor — queried from the Cloudflare analytics API.
  // Set these as Worker secrets: wrangler secret put CLOUDFLARE_ACCOUNT_ID
  CLOUDFLARE_ACCOUNT_ID?: string
  CLOUDFLARE_API_TOKEN?: string
}

export type Protocol = 'aave' | 'morpho'
export type AuthMode = 'wallet_only' | 'password' | 'hybrid'
export type PlanCode = 'free' | 'pro' | 'max'
export type Severity = 'warning' | 'danger' | 'critical'
export type Delivery = 'email' | 'telegram' | 'both'
export type AlertType = 'health_factor' | 'collateral_price_drop' | 'borrow_rate_spike'

export interface SubscriptionPlan {
  code: PlanCode
  name: string
  priceUsdc: number
  billingPeriodDays: number
  walletLimit: number
  historyDays: number
  syncIntervalMinutes: number
  alertsEnabled: boolean
  fullPnlEnabled: boolean
  exportsEnabled: boolean
  advancedAnalyticsEnabled: boolean
  featureFlagsJson: string | null
}

export interface AccountRow {
  id: string
  email: string | null
  username: string | null
  display_name: string | null
  avatar_url: string | null
  bio: string | null
  timezone: string | null
  website_url: string | null
  email_verified_at: number | null
  telegram_chat_id: string | null
  primary_wallet_address: string | null
  auth_mode: AuthMode
  created_at: number
  updated_at: number
}

export interface AccountWalletRow {
  id: string
  account_id: string
  wallet_address: string
  chain_id: number
  label: string | null
  is_primary: number
  created_at: number
}

export interface AccountProfile extends AccountRow {
  effective_plan: SubscriptionPlan
  wallets: AccountWalletRow[]
}

export interface SessionAccount extends AccountRow {
  session_id: string
  account_id: string
  expires_at: number
}

/** A position reading normalized across protocols. */
export interface Position {
  protocol: Protocol
  healthFactor: number
  collateralUsd: number | null
  debtUsd: number | null
  hasPosition: boolean
  /** Free-form label for the position, e.g. a Morpho market key. */
  label?: string
}

/** A row from alert_rules joined with its wallet + owning account. */
export interface AlertRuleRow {
  id: string
  monitored_wallet_id: string
  account_id: string | null
  user_wallet: string
  protocol: Protocol
  alert_type: AlertType
  threshold_value: number
  severity: Severity
  delivery: Delivery
  quiet_hours_start: number | null
  quiet_hours_end: number | null
  target_wallet: string
  email: string | null
  telegram_chat_id: string | null
}
