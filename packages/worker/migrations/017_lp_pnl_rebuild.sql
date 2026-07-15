-- LP PnL rebuild: drop the old four-table schema and replace with a clean
-- three-table design. The old tables were never populated in production
-- (wallet_liquidity_positions was always empty), so no data is lost.
--
-- New design:
--   lp_positions      — one row per position lifetime, stores running totals
--   lp_events         — immutable ledger of on-chain events (deposit/withdraw/collect)
--   lp_snapshots      — one row per position per day for charting
--
-- liquidity_pools stays in PRICE_DB (not touched here — that is a separate DB).
-- The rewards table is dropped without replacement; rewards will be a separate
-- feature when there is an actual gauge-staking indexer.

-- ── Drop old tables ───────────────────────────────────────────────────────────

DROP TABLE IF EXISTS wallet_liquidity_position_rewards;
DROP TABLE IF EXISTS wallet_liquidity_position_snapshots;
DROP TABLE IF EXISTS wallet_liquidity_position_events;
DROP TABLE IF EXISTS wallet_liquidity_positions;

-- ── lp_positions ─────────────────────────────────────────────────────────────
-- One row per wallet × position (NFT tokenId for CL, pool address for V2).
-- Running totals are updated incrementally on each sync — events are the source
-- of truth, this row is a materialised view over them for fast reads.

CREATE TABLE lp_positions (
  id              TEXT PRIMARY KEY,           -- UUID
  account_id      TEXT,                       -- FK accounts.id (nullable — monitored wallets)
  wallet_address  TEXT    NOT NULL,
  chain_id        INTEGER NOT NULL DEFAULT 8453,

  -- Pool identity
  protocol        TEXT    NOT NULL,           -- 'aerodrome_cl' | 'aerodrome_v2' | 'uniswap_v3'
  pool_address    TEXT    NOT NULL,
  position_ref    TEXT    NOT NULL,           -- NFT tokenId (CL) or 'v2-lp' (V2)
  position_type   TEXT    NOT NULL            -- 'cl' | 'v2'
    CHECK (position_type IN ('cl', 'v2')),

  -- Token pair
  token0_address  TEXT    NOT NULL,
  token1_address  TEXT    NOT NULL,
  token0_symbol   TEXT,
  token1_symbol   TEXT,
  token0_decimals INTEGER NOT NULL DEFAULT 18,
  token1_decimals INTEGER NOT NULL DEFAULT 18,

  -- CL range (null for V2)
  tick_lower      INTEGER,
  tick_upper      INTEGER,
  fee_or_spacing  INTEGER,                    -- fee tier (V3) or tick spacing (Slipstream)

  -- Lifecycle
  status          TEXT    NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'closed')),
  opened_at       INTEGER,                    -- unix timestamp of first IncreaseLiquidity
  closed_at       INTEGER,                    -- unix timestamp of final DecreaseLiquidity
  last_event_at   INTEGER,

  -- Running totals (updated each sync from the event ledger)
  total_deposited_usd      REAL NOT NULL DEFAULT 0,
  total_withdrawn_usd      REAL NOT NULL DEFAULT 0,
  total_fees_collected_usd REAL NOT NULL DEFAULT 0,

  -- Current state (refreshed each sync from on-chain reads)
  current_liquidity        TEXT,              -- raw uint128 liquidity (CL) or LP balance (V2)
  current_token0_amount    REAL,
  current_token1_amount    REAL,
  unclaimed_fees_token0    REAL,
  unclaimed_fees_token1    REAL,
  current_value_usd        REAL,
  unclaimed_fees_usd       REAL,

  -- Last computed PnL (denormalised for fast dashboard reads)
  realized_pnl_usd         REAL,
  unrealized_pnl_usd       REAL,
  total_pnl_usd            REAL,
  fee_pnl_usd              REAL,
  hodl_value_usd           REAL,             -- HODL benchmark at current prices
  il_usd                   REAL,             -- impermanent loss (negative = loss)
  il_pct                   REAL,

  -- CL range context
  is_in_range              INTEGER,           -- 1 / 0 / NULL
  price_lower_usd          REAL,             -- token0 USD price at tickLower
  price_upper_usd          REAL,             -- token0 USD price at tickUpper
  pool_price_token0        REAL,             -- current pool price of token0 in token1 units

  last_synced_at  INTEGER,
  created_at      INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at      INTEGER NOT NULL DEFAULT (unixepoch()),

  UNIQUE (wallet_address, chain_id, protocol, pool_address, position_ref)
);

CREATE INDEX idx_lp_positions_account   ON lp_positions (account_id, status);
CREATE INDEX idx_lp_positions_wallet    ON lp_positions (wallet_address, chain_id, status);

-- ── lp_events ────────────────────────────────────────────────────────────────
-- Immutable ledger. One row per on-chain event. Never updated after insert.
-- event_type values:
--   deposit   — IncreaseLiquidity (CL) or Mint (V2)
--   withdraw  — DecreaseLiquidity (CL) or Burn (V2)
--   collect   — Collect (CL only; V2 fees compound into LP token)

CREATE TABLE lp_events (
  id              TEXT    PRIMARY KEY,
  position_id     TEXT    NOT NULL REFERENCES lp_positions(id) ON DELETE CASCADE,
  wallet_address  TEXT    NOT NULL,
  chain_id        INTEGER NOT NULL DEFAULT 8453,

  tx_hash         TEXT    NOT NULL,
  log_index       INTEGER NOT NULL,
  block_number    INTEGER NOT NULL,
  block_timestamp INTEGER NOT NULL,

  event_type      TEXT    NOT NULL
    CHECK (event_type IN ('deposit', 'withdraw', 'collect')),

  token0_amount   REAL,                       -- absolute token quantities (always positive)
  token1_amount   REAL,
  token0_price_usd REAL,                      -- spot price at event time (from token_prices)
  token1_price_usd REAL,
  value_usd       REAL,                       -- token0_amount * price0 + token1_amount * price1

  UNIQUE (position_id, tx_hash, log_index)
);

CREATE INDEX idx_lp_events_position  ON lp_events (position_id, block_timestamp ASC);
CREATE INDEX idx_lp_events_wallet    ON lp_events (wallet_address, block_timestamp DESC);

-- ── lp_snapshots ─────────────────────────────────────────────────────────────
-- One row per position per UTC day. Written by the daily cron, not every sync.
-- Keeps chart history without growing unboundedly on every 5-min tick.

CREATE TABLE lp_snapshots (
  id                      TEXT    PRIMARY KEY,
  position_id             TEXT    NOT NULL REFERENCES lp_positions(id) ON DELETE CASCADE,
  wallet_address          TEXT    NOT NULL,
  chain_id                INTEGER NOT NULL DEFAULT 8453,
  snapshot_date           TEXT    NOT NULL,   -- 'YYYY-MM-DD'

  current_value_usd       REAL,
  unclaimed_fees_usd      REAL,
  total_pnl_usd           REAL,
  hodl_value_usd          REAL,
  il_usd                  REAL,
  token0_amount           REAL,
  token1_amount           REAL,
  pool_price_token0       REAL,
  is_in_range             INTEGER,

  created_at INTEGER NOT NULL DEFAULT (unixepoch()),

  UNIQUE (position_id, snapshot_date)
);

CREATE INDEX idx_lp_snapshots_position ON lp_snapshots (position_id, snapshot_date ASC);
