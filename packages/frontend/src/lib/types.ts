export interface SubscriptionPlan {
  code: "free" | "pro" | "max";
  name: string;
  priceUsdc: number;
  walletLimit: number;
  alertsEnabled: boolean;
  fullPnlEnabled: boolean;
  billingPeriodDays?: number;
  historyDays?: number;
  syncIntervalMinutes?: number;
  exportsEnabled?: boolean;
  advancedAnalyticsEnabled?: boolean;
}

export interface AccountWallet {
  id: string;
  account_id: string;
  wallet_address: string;
  chain_id: number;
  label: string | null;
  is_primary: number;
  created_at: number;
}

export interface AccountProfile {
  id: string;
  email: string | null;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  timezone: string | null;
  website_url: string | null;
  email_verified_at: number | null;
  telegram_chat_id: string | null;
  primary_wallet_address: string | null;
  auth_mode: string;
  created_at: number;
  updated_at: number;
  effective_plan: SubscriptionPlan;
  effective_plan_code?: string;
  wallets: AccountWallet[];
}

export interface MonitoredWallet {
  id: string;
  user_wallet: string;
  target_wallet: string;
  account_id: string | null;
  chain_id: number;
  created_at: number;
}

export interface ProtocolPosition {
  monitored_wallet_id: string;
  target_wallet: string;
  protocol: string;
  health_factor: number | null;
  collateral_usd: number | null;
  debt_usd: number | null;
  snapshot_at: number;
}

export interface AlertHistoryRow {
  id: string;
  target_wallet: string;
  protocol: string;
  alert_type: string;
  severity: string;
  threshold_value: number;
  value_at_trigger: number | null;
  delivered_via: string | null;
  triggered_at: number;
}

export interface AlertRuleRow {
  id: string;
  monitored_wallet_id: string;
  target_wallet: string;
  protocol: string;
  alert_type: string;
  threshold_value: number;
  severity: string;
  delivery: string;
  quiet_hours_start: number | null;
  quiet_hours_end: number | null;
}

export interface PnlOverview {
  token_positions: {
    available: boolean;
    position_count: number;
    cost_basis_total_usd: number;
    realized_pnl_usd: number;
    unrealized_pnl_usd: number;
    market_value_usd: number;
  };
  liquidity_positions: {
    available: boolean;
    position_count: number;
    current_value_usd: number;
    total_pnl_usd: number | null;
    impermanent_loss_usd: number | null;
    last_updated_at?: number | null;
  };
  combined_total_pnl_usd: number | null;
  last_updated_at?: number | null;
}

export interface WalletSyncState {
  wallet_address: string;
  last_synced_block: number | null;
  sync_status: string | null;
  last_synced_at: number | null;
  last_error: string | null;
}

export interface DashboardResponse {
  account_id: string;
  effective_plan_code: string;
  system_alert: string | null;
  monitored_wallets: MonitoredWallet[];
  latest_protocol_positions: ProtocolPosition[];
  recent_alerts: AlertHistoryRow[];
  wallets: WalletSyncState[];
  pnl_overview: PnlOverview;
}

export interface TokenPnlRow {
  wallet_address: string;
  token_address: string;
  token_symbol: string | null;
  token_name: string | null;
  canonical_symbol: string | null;
  logo_url: string | null;
  quantity: number;
  average_cost_basis_usd: number | null;
  cost_basis_total_usd: number | null;
  realized_pnl_usd: number;
  unrealized_pnl_usd: number | null;
  last_price_usd: number | null;
  market_value_usd: number | null;
  updated_at: number;
}

export interface TokenPnlResponse {
  available: boolean;
  rows: TokenPnlRow[];
  summary?: DashboardResponse["pnl_overview"]["token_positions"];
}

export interface LiquidityPnlRow {
  position_id: string;
  wallet_address: string;
  chain_id: number;
  pool_address: string;
  protocol: string;
  position_ref: string | null;
  /** "cl" = concentrated liquidity (V3/Slipstream), "v2" = constant-product */
  position_type: "cl" | "v2" | string;
  status: string;
  token0_symbol: string | null;
  token1_symbol: string | null;
  token0_address: string | null;
  token1_address: string | null;
  current_position_value_usd: number | null;
  current_unclaimed_fees_usd: number | null;
  total_deposited_usd: number;
  total_withdrawn_usd: number;
  total_fees_realized_usd: number;
  /** total_withdrawn_usd + total_fees_realized_usd — what you've already received back */
  total_proceeds_usd: number;
  total_gas_cost_usd: number;
  snapshot_at: number | null;
  net_value_usd: number | null;
  /** Current wallet-owned token amounts from the latest snapshot */
  token0_amount: number | null;
  token1_amount: number | null;
  /** Exchange rate: price of token0 denominated in token1 at last snapshot */
  pool_price_token0_in_token1: number | null;
  /** Whether the current pool price is within this position's tick range (CL only) */
  is_in_range: boolean | null;
  /** USD price of token0 at the lower tick boundary (CL only) */
  price_lower_token0_usd: number | null;
  /** USD price of token0 at the upper tick boundary (CL only) */
  price_upper_token0_usd: number | null;
  hodl_benchmark_value_usd: number | null;
  impermanent_loss_usd: number | null;
  impermanent_loss_pct: number | null;
  total_pnl_usd: number | null;
  fee_pnl_usd: number | null;
  price_pnl_usd: number | null;
}

export interface LiquidityPnlResponse {
  account_id: string;
  effective_plan_code: string;
  available: boolean;
  rows: LiquidityPnlRow[];
  summary: {
    available: boolean;
    position_count: number;
    current_value_usd: number;
    total_pnl_usd: number | null;
    impermanent_loss_usd: number | null;
    last_updated_at: number | null;
  };
}

export interface LiquidityPositionSnapshotPoint {
  snapshot_at: number;
  position_value_usd: number | null;
  hodl_benchmark_value_usd: number | null;
  impermanent_loss_usd: number | null;
  total_pnl_usd: number | null;
}

export interface LiquidityPositionEvent {
  tx_hash: string;
  block_timestamp: number;
  event_type: string;
  token0_delta: number | null;
  token1_delta: number | null;
  gross_value_usd: number | null;
  fee_value_usd: number | null;
}

export interface LiquidityPositionHistoryResponse {
  account_id: string;
  position_id: string;
  available: boolean;
  points: LiquidityPositionSnapshotPoint[];
  events: LiquidityPositionEvent[];
}

export interface PricePoint {
  price_date: string;
  price_usd: number;
}

export interface PortfolioSnapshotPoint {
  snapshot_date: string;
  total_value_usd: number;
}

export interface PortfolioHistoryResponse {
  account_id: string;
  available: boolean;
  points: PortfolioSnapshotPoint[];
  latest_value_usd: number | null;
  pct_change: number | null;
}

export interface TokenPnlHistoryPoint {
  date: string;
  quantity: number;
  price_usd: number | null;
  market_value_usd: number | null;
  cost_basis_usd: number;
  unrealized_pnl_usd: number | null;
  realized_pnl_usd: number;
  total_pnl_usd: number | null;
}

export interface TokenPnlHistoryResponse {
  account_id: string;
  wallet_address: string;
  token_address: string;
  available: boolean;
  token_symbol: string | null;
  points: TokenPnlHistoryPoint[];
}

export interface TokenLotRow {
  acquired_at: number;
  acquisition_tx_hash: string;
  amount_acquired: number;
  amount_remaining: number;
  cost_basis_total_usd: number;
  cost_basis_per_unit_usd: number;
}

export interface TokenLotsResponse {
  account_id: string;
  wallet_address: string;
  token_address: string;
  available: boolean;
  rows: TokenLotRow[];
}

export interface AlertRulesResponse {
  account_id: string;
  rows: AlertRuleRow[];
}

export interface AlertHistoryResponse {
  account_id: string;
  rows: AlertHistoryRow[];
}
