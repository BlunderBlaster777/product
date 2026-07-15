-- Foundation for LP / concentrated-liquidity PnL and impermanent-loss tracking.
-- This does not compute IL yet; it creates the normalized state needed so an
-- indexer can ingest pool metadata, position lifecycle events, and benchmarked
-- snapshots without reworking the token-only PnL schema later.

CREATE TABLE IF NOT EXISTS liquidity_pools (
  chain_id INTEGER NOT NULL DEFAULT 8453,
  pool_address TEXT NOT NULL,
  protocol TEXT NOT NULL,
  protocol_version TEXT,
  factory_address TEXT,
  token0_address TEXT NOT NULL,
  token1_address TEXT NOT NULL,
  token0_symbol TEXT,
  token1_symbol TEXT,
  token0_decimals INTEGER,
  token1_decimals INTEGER,
  fee_tier_bps INTEGER,
  pool_type TEXT NOT NULL DEFAULT 'constant_product'
    CHECK (pool_type IN ('constant_product', 'concentrated_liquidity', 'stable_swap', 'weighted', 'unknown')),
  source_ref TEXT,
  created_at INTEGER DEFAULT (unixepoch()),
  updated_at INTEGER DEFAULT (unixepoch()),
  PRIMARY KEY (chain_id, pool_address)
);

CREATE INDEX IF NOT EXISTS idx_liquidity_pools_protocol
  ON liquidity_pools (protocol, pool_type);

CREATE INDEX IF NOT EXISTS idx_liquidity_pools_tokens
  ON liquidity_pools (chain_id, token0_address, token1_address);

CREATE TABLE IF NOT EXISTS wallet_liquidity_positions (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  wallet_address TEXT NOT NULL,
  chain_id INTEGER NOT NULL DEFAULT 8453,
  pool_address TEXT NOT NULL,
  protocol TEXT NOT NULL,
  position_ref TEXT,
  position_type TEXT NOT NULL DEFAULT 'lp_token'
    CHECK (position_type IN ('lp_token', 'nft_range', 'vault_share', 'staking_receipt', 'unknown')),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'closed', 'migrated', 'unknown')),
  opened_at INTEGER,
  closed_at INTEGER,
  last_event_at INTEGER,
  entry_tx_hash TEXT,
  exit_tx_hash TEXT,
  token0_address TEXT NOT NULL,
  token1_address TEXT NOT NULL,
  token0_symbol TEXT,
  token1_symbol TEXT,
  current_liquidity_raw TEXT,
  current_token0_amount REAL,
  current_token1_amount REAL,
  current_position_value_usd REAL,
  current_unclaimed_fees_usd REAL,
  total_deposited_usd REAL NOT NULL DEFAULT 0,
  total_withdrawn_usd REAL NOT NULL DEFAULT 0,
  total_fees_realized_usd REAL NOT NULL DEFAULT 0,
  total_gas_cost_usd REAL NOT NULL DEFAULT 0,
  last_snapshot_at INTEGER,
  created_at INTEGER DEFAULT (unixepoch()),
  updated_at INTEGER DEFAULT (unixepoch()),
  UNIQUE (wallet_address, chain_id, protocol, pool_address, position_ref)
);

CREATE INDEX IF NOT EXISTS idx_wallet_liquidity_positions_wallet_status
  ON wallet_liquidity_positions (wallet_address, status, last_event_at DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_liquidity_positions_account_status
  ON wallet_liquidity_positions (account_id, status, last_event_at DESC);

CREATE TABLE IF NOT EXISTS wallet_liquidity_position_events (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  position_id TEXT NOT NULL REFERENCES wallet_liquidity_positions(id) ON DELETE CASCADE,
  wallet_address TEXT NOT NULL,
  chain_id INTEGER NOT NULL DEFAULT 8453,
  tx_hash TEXT NOT NULL,
  log_index INTEGER,
  block_number INTEGER,
  block_timestamp INTEGER NOT NULL,
  event_type TEXT NOT NULL
    CHECK (event_type IN ('open', 'increase', 'decrease', 'collect_fees', 'close', 'rebalance', 'stake', 'unstake', 'reward_claim', 'transfer', 'unknown')),
  token0_delta REAL,
  token1_delta REAL,
  lp_token_delta REAL,
  liquidity_delta_raw TEXT,
  token0_price_usd REAL,
  token1_price_usd REAL,
  gross_value_usd REAL,
  fee_value_usd REAL,
  gas_cost_usd REAL,
  notes TEXT,
  raw_event_json TEXT,
  created_at INTEGER DEFAULT (unixepoch()),
  UNIQUE (position_id, tx_hash, log_index, event_type)
);

CREATE INDEX IF NOT EXISTS idx_wallet_liquidity_position_events_position_time
  ON wallet_liquidity_position_events (position_id, block_timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_liquidity_position_events_wallet_time
  ON wallet_liquidity_position_events (wallet_address, block_timestamp DESC);

CREATE TABLE IF NOT EXISTS wallet_liquidity_position_snapshots (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  position_id TEXT NOT NULL REFERENCES wallet_liquidity_positions(id) ON DELETE CASCADE,
  wallet_address TEXT NOT NULL,
  chain_id INTEGER NOT NULL DEFAULT 8453,
  snapshot_at INTEGER NOT NULL,
  pool_price_token0_in_token1 REAL,
  token0_amount REAL,
  token1_amount REAL,
  position_value_usd REAL,
  unclaimed_fees_token0 REAL,
  unclaimed_fees_token1 REAL,
  unclaimed_fees_usd REAL,
  net_value_usd REAL,
  hodl_benchmark_value_usd REAL,
  impermanent_loss_usd REAL,
  impermanent_loss_pct REAL,
  total_pnl_usd REAL,
  fee_pnl_usd REAL,
  price_pnl_usd REAL,
  gas_cost_total_usd REAL,
  created_at INTEGER DEFAULT (unixepoch()),
  UNIQUE (position_id, snapshot_at)
);

CREATE INDEX IF NOT EXISTS idx_wallet_liquidity_position_snapshots_position_time
  ON wallet_liquidity_position_snapshots (position_id, snapshot_at DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_liquidity_position_snapshots_wallet_time
  ON wallet_liquidity_position_snapshots (wallet_address, snapshot_at DESC);

CREATE TABLE IF NOT EXISTS wallet_liquidity_position_rewards (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  position_id TEXT NOT NULL REFERENCES wallet_liquidity_positions(id) ON DELETE CASCADE,
  wallet_address TEXT NOT NULL,
  chain_id INTEGER NOT NULL DEFAULT 8453,
  reward_token_address TEXT NOT NULL,
  reward_token_symbol TEXT,
  reward_source TEXT,
  tx_hash TEXT NOT NULL,
  log_index INTEGER,
  claimed_at INTEGER NOT NULL,
  amount_raw TEXT,
  amount_decimal REAL,
  price_usd_at_time REAL,
  value_usd_at_time REAL,
  created_at INTEGER DEFAULT (unixepoch()),
  UNIQUE (position_id, tx_hash, log_index, reward_token_address)
);

CREATE INDEX IF NOT EXISTS idx_wallet_liquidity_position_rewards_position_time
  ON wallet_liquidity_position_rewards (position_id, claimed_at DESC);