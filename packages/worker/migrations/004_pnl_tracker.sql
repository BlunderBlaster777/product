-- Asset metadata used by the PnL tracker to map on-chain token addresses
-- to symbols, decimals, and the price series we should join against.
CREATE TABLE IF NOT EXISTS asset_metadata (
  chain_id INTEGER NOT NULL,
  token_address TEXT NOT NULL,
  symbol TEXT,
  name TEXT,
  decimals INTEGER,
  canonical_symbol TEXT,
  price_symbol TEXT,
  coingecko_coin_id TEXT,
  is_stablecoin INTEGER DEFAULT 0,
  is_spam INTEGER DEFAULT 0,
  created_at INTEGER DEFAULT (unixepoch()),
  updated_at INTEGER DEFAULT (unixepoch()),
  PRIMARY KEY (chain_id, token_address)
);

CREATE INDEX IF NOT EXISTS idx_asset_metadata_symbol
  ON asset_metadata (symbol);
CREATE INDEX IF NOT EXISTS idx_asset_metadata_price_symbol
  ON asset_metadata (price_symbol);

-- Tracks how far transaction ingestion has progressed for each wallet.
CREATE TABLE IF NOT EXISTS wallet_sync_state (
  wallet_address TEXT NOT NULL,
  chain_id INTEGER NOT NULL DEFAULT 8453,
  sync_source TEXT NOT NULL DEFAULT 'alchemy',
  last_synced_block INTEGER,
  last_synced_at INTEGER,
  last_tx_hash TEXT,
  sync_status TEXT NOT NULL DEFAULT 'idle'
    CHECK (sync_status IN ('idle', 'running', 'error')),
  last_error TEXT,
  created_at INTEGER DEFAULT (unixepoch()),
  updated_at INTEGER DEFAULT (unixepoch()),
  PRIMARY KEY (wallet_address, chain_id)
);

-- Normalized transaction envelope per tracked wallet.
CREATE TABLE IF NOT EXISTS wallet_transactions (
  wallet_address TEXT NOT NULL,
  chain_id INTEGER NOT NULL DEFAULT 8453,
  tx_hash TEXT NOT NULL,
  block_number INTEGER,
  tx_index INTEGER,
  block_timestamp INTEGER,
  from_address TEXT,
  to_address TEXT,
  method_id TEXT,
  status TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('pending', 'confirmed', 'reverted')),
  value_native TEXT,
  gas_used TEXT,
  gas_price_wei TEXT,
  fee_native TEXT,
  fee_usd REAL,
  raw_payload TEXT,
  created_at INTEGER DEFAULT (unixepoch()),
  updated_at INTEGER DEFAULT (unixepoch()),
  PRIMARY KEY (wallet_address, tx_hash)
);

CREATE INDEX IF NOT EXISTS idx_wallet_transactions_wallet_time
  ON wallet_transactions (wallet_address, block_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_transactions_chain_hash
  ON wallet_transactions (chain_id, tx_hash);

-- Token-level movements derived from transaction traces/logs.
CREATE TABLE IF NOT EXISTS wallet_token_transfers (
  wallet_address TEXT NOT NULL,
  chain_id INTEGER NOT NULL DEFAULT 8453,
  tx_hash TEXT NOT NULL,
  log_index INTEGER NOT NULL,
  block_number INTEGER,
  block_timestamp INTEGER,
  token_address TEXT NOT NULL,
  token_symbol TEXT,
  counterparty_address TEXT,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  transfer_type TEXT NOT NULL DEFAULT 'unknown'
    CHECK (transfer_type IN ('trade', 'transfer', 'bridge', 'airdrop', 'fee', 'unknown')),
  amount_raw TEXT NOT NULL,
  amount_decimal REAL,
  price_symbol TEXT,
  price_usd_at_time REAL,
  value_usd_at_time REAL,
  notes TEXT,
  created_at INTEGER DEFAULT (unixepoch()),
  updated_at INTEGER DEFAULT (unixepoch()),
  PRIMARY KEY (wallet_address, tx_hash, log_index)
);

CREATE INDEX IF NOT EXISTS idx_wallet_token_transfers_wallet_token_time
  ON wallet_token_transfers (wallet_address, token_address, block_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_token_transfers_price_symbol
  ON wallet_token_transfers (price_symbol, block_timestamp DESC);

-- Open acquisition lots used for FIFO/LIFO/HIFO cost-basis matching.
CREATE TABLE IF NOT EXISTS wallet_token_lots (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  wallet_address TEXT NOT NULL,
  chain_id INTEGER NOT NULL DEFAULT 8453,
  token_address TEXT NOT NULL,
  token_symbol TEXT,
  acquisition_tx_hash TEXT NOT NULL,
  acquisition_log_index INTEGER,
  acquired_at INTEGER NOT NULL,
  amount_acquired REAL NOT NULL,
  amount_remaining REAL NOT NULL,
  cost_basis_total_usd REAL NOT NULL,
  cost_basis_per_unit_usd REAL NOT NULL,
  source_transfer_type TEXT,
  created_at INTEGER DEFAULT (unixepoch()),
  updated_at INTEGER DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_wallet_token_lots_wallet_token_time
  ON wallet_token_lots (wallet_address, token_address, acquired_at ASC);
CREATE INDEX IF NOT EXISTS idx_wallet_token_lots_remaining
  ON wallet_token_lots (wallet_address, token_address, amount_remaining);

-- Realized PnL records produced when a disposal consumes one or more lots.
CREATE TABLE IF NOT EXISTS wallet_token_realized_pnl (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  wallet_address TEXT NOT NULL,
  chain_id INTEGER NOT NULL DEFAULT 8453,
  token_address TEXT NOT NULL,
  token_symbol TEXT,
  disposal_tx_hash TEXT NOT NULL,
  disposal_log_index INTEGER,
  lot_id TEXT NOT NULL REFERENCES wallet_token_lots(id) ON DELETE CASCADE,
  disposed_at INTEGER NOT NULL,
  amount_disposed REAL NOT NULL,
  proceeds_usd REAL NOT NULL,
  cost_basis_usd REAL NOT NULL,
  realized_pnl_usd REAL NOT NULL,
  holding_period_seconds INTEGER,
  created_at INTEGER DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_wallet_token_realized_pnl_wallet_token_time
  ON wallet_token_realized_pnl (wallet_address, token_address, disposed_at DESC);

-- Cached current position / unrealized PnL state per wallet and token.
CREATE TABLE IF NOT EXISTS wallet_token_positions (
  wallet_address TEXT NOT NULL,
  chain_id INTEGER NOT NULL DEFAULT 8453,
  token_address TEXT NOT NULL,
  token_symbol TEXT,
  canonical_symbol TEXT,
  price_symbol TEXT,
  quantity REAL NOT NULL DEFAULT 0,
  average_cost_basis_usd REAL,
  cost_basis_total_usd REAL,
  realized_pnl_usd REAL NOT NULL DEFAULT 0,
  unrealized_pnl_usd REAL,
  last_price_usd REAL,
  last_priced_at INTEGER,
  updated_at INTEGER DEFAULT (unixepoch()),
  PRIMARY KEY (wallet_address, chain_id, token_address)
);

CREATE INDEX IF NOT EXISTS idx_wallet_token_positions_wallet_symbol
  ON wallet_token_positions (wallet_address, token_symbol);