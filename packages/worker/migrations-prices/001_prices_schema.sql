-- Prime Metrics Prices Database
-- Stores all market/price data: token registry, daily prices, pool data.
-- Kept separate from the user DB (defi-alerts-db) so wallet-indexing writes
-- don't compete with price reads for D1 quota.

-- ── Token registry ──────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS tokens (
  symbol TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  canonical_symbol TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('binance', 'geckoterminal')),
  source_ref TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS token_prices (
  token_symbol TEXT NOT NULL,
  price_date TEXT NOT NULL,
  price_usd REAL NOT NULL,
  PRIMARY KEY (token_symbol, price_date)
);

CREATE INDEX IF NOT EXISTS idx_token_prices_symbol_date
  ON token_prices (token_symbol, price_date DESC);

-- Added by migration 005 equivalent
ALTER TABLE tokens ADD COLUMN base_address TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tokens_base_address
  ON tokens (base_address);

-- ── Asset metadata ───────────────────────────────────────────────────────────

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
  logo_url TEXT,
  created_at INTEGER DEFAULT (unixepoch()),
  updated_at INTEGER DEFAULT (unixepoch()),
  PRIMARY KEY (chain_id, token_address)
);

CREATE INDEX IF NOT EXISTS idx_asset_metadata_symbol
  ON asset_metadata (symbol);
CREATE INDEX IF NOT EXISTS idx_asset_metadata_price_symbol
  ON asset_metadata (price_symbol);

-- ── Liquidity pools ──────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS liquidity_pools (
  chain_id INTEGER NOT NULL DEFAULT 8453,
  pool_address TEXT NOT NULL,
  protocol TEXT NOT NULL,
  pool_type TEXT NOT NULL DEFAULT 'constant_product'
    CHECK (pool_type IN ('constant_product', 'concentrated_liquidity', 'stable_swap', 'weighted', 'unknown')),
  token0_address TEXT,
  token1_address TEXT,
  token0_symbol TEXT,
  token1_symbol TEXT,
  token0_decimals INTEGER,
  token1_decimals INTEGER,
  fee_tier INTEGER,
  created_at INTEGER DEFAULT (unixepoch()),
  updated_at INTEGER DEFAULT (unixepoch()),
  PRIMARY KEY (chain_id, pool_address)
);

CREATE INDEX IF NOT EXISTS idx_liquidity_pools_protocol_type
  ON liquidity_pools (protocol, pool_type);

-- ── On-chain pool price index ────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS known_pools (
  pool_address   TEXT PRIMARY KEY,
  pool_type      TEXT NOT NULL CHECK (pool_type IN ('v2', 'v3')),
  protocol       TEXT NOT NULL,
  token0_address TEXT NOT NULL,
  token1_address TEXT NOT NULL,
  active         INTEGER NOT NULL DEFAULT 1,
  created_at     INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS pool_derived_token_prices (
  pool_address   TEXT NOT NULL,
  token_address  TEXT NOT NULL,
  price_date     TEXT NOT NULL,
  price_usd      REAL NOT NULL,
  PRIMARY KEY (pool_address, token_address, price_date)
);

CREATE INDEX IF NOT EXISTS idx_pool_derived_prices_token_date
  ON pool_derived_token_prices (token_address, price_date DESC);
