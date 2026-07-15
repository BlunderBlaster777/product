-- Users table
CREATE TABLE IF NOT EXISTS users (
  wallet_address TEXT PRIMARY KEY,
  email TEXT,
  telegram_chat_id TEXT,
  tier TEXT DEFAULT 'free' CHECK (tier IN ('free', 'pro', 'whale')),
  subscription_expiry INTEGER,
  created_at INTEGER DEFAULT (unixepoch())
);

-- Wallets to monitor
CREATE TABLE IF NOT EXISTS monitored_wallets (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_wallet TEXT REFERENCES users(wallet_address) ON DELETE CASCADE,
  target_wallet TEXT NOT NULL,
  chain_id INTEGER DEFAULT 8453,
  created_at INTEGER DEFAULT (unixepoch())
);

-- Alert rules per wallet
CREATE TABLE IF NOT EXISTS alert_rules (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  monitored_wallet_id TEXT REFERENCES monitored_wallets(id) ON DELETE CASCADE,
  protocol TEXT NOT NULL CHECK (protocol IN ('aave', 'morpho')),
  alert_type TEXT NOT NULL CHECK (alert_type IN ('health_factor', 'collateral_price_drop', 'borrow_rate_spike')),
  threshold_value REAL NOT NULL,
  severity TEXT DEFAULT 'warning' CHECK (severity IN ('warning', 'danger', 'critical')),
  delivery TEXT DEFAULT 'email' CHECK (delivery IN ('email', 'telegram', 'both')),
  quiet_hours_start INTEGER,
  quiet_hours_end INTEGER,
  created_at INTEGER DEFAULT (unixepoch())
);

-- Alert delivery log
CREATE TABLE IF NOT EXISTS alert_history (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  alert_rule_id TEXT REFERENCES alert_rules(id) ON DELETE CASCADE,
  triggered_at INTEGER DEFAULT (unixepoch()),
  value_at_trigger REAL,
  delivered_via TEXT,
  delivered_at INTEGER
);

-- Protocol position snapshots
CREATE TABLE IF NOT EXISTS protocol_snapshots (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  wallet_address TEXT NOT NULL,
  protocol TEXT NOT NULL,
  chain_id INTEGER DEFAULT 8453,
  health_factor REAL,
  collateral_usd REAL,
  debt_usd REAL,
  snapshot_at INTEGER DEFAULT (unixepoch())
);

-- Token trade PnL records (Phase 3)
CREATE TABLE IF NOT EXISTS token_trades (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  wallet_address TEXT NOT NULL,
  token_address TEXT NOT NULL,
  token_symbol TEXT,
  tx_hash TEXT UNIQUE NOT NULL,
  trade_type TEXT CHECK (trade_type IN ('buy', 'sell')),
  amount REAL,
  price_usd_at_time REAL,
  gas_cost_usd REAL,
  net_pnl_usd REAL,
  traded_at INTEGER,
  created_at INTEGER DEFAULT (unixepoch())
);

-- Indexes for the hot query paths (latest snapshot per wallet+protocol,
-- recent alert lookups for rate limiting, PnL by wallet)
CREATE INDEX IF NOT EXISTS idx_snapshots_wallet_protocol_time
  ON protocol_snapshots (wallet_address, protocol, snapshot_at DESC);
CREATE INDEX IF NOT EXISTS idx_alert_history_rule_time
  ON alert_history (alert_rule_id, triggered_at DESC);
CREATE INDEX IF NOT EXISTS idx_token_trades_wallet
  ON token_trades (wallet_address, traded_at DESC);
