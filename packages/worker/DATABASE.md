# Databases

Two Cloudflare D1 databases. Split intentionally: wallet-indexing writes (frequent, per-user) don't compete with price reads (shared across all users, high-volume).

---

## DB split rationale

`DB` (user data) and `PRICE_DB` (market data) are separate D1 bindings in `wrangler.toml`. This means:
- Price queries from the dashboard never contend with a wallet sync happening in the background.
- `token_prices` (high read volume, shared across users) stays in its own quota pool.
- A misconfigured script that hammers price writes won't eat the user-data DB's daily quota.

The Worker accesses both via `env.DB` and `env.PRICE_DB`.

---

## defi-alerts-db (env.DB)

User data. Accounts, sessions, wallets, PnL positions, alert rules, alert history.

**D1 database ID:** `9a086a1d-3734-4b81-addb-1de85d606695`  
**Migrations:** `packages/worker/migrations/`

### accounts

The central identity table. One row per registered user.

```
id               TEXT  PRIMARY KEY   (UUID)
email            TEXT  UNIQUE
username         TEXT  UNIQUE
display_name     TEXT
avatar_url       TEXT
bio              TEXT
timezone         TEXT
website_url      TEXT
email_verified_at INTEGER
telegram_chat_id TEXT               — used by alert engine for Telegram delivery
primary_wallet_address TEXT
auth_mode        TEXT               — 'wallet_only' | 'password' | 'hybrid'
password_hash    TEXT               — PBKDF2-SHA256, stored as "salt:hash" hex
created_at       INTEGER
updated_at       INTEGER
```

### account_wallets

Wallets the account owner has linked for their own tracking.

```
id               TEXT  PRIMARY KEY
account_id       TEXT  REFERENCES accounts(id)
wallet_address   TEXT
chain_id         INTEGER  DEFAULT 8453
label            TEXT
is_primary       INTEGER  DEFAULT 0
created_at       INTEGER
```

### sessions

Active login sessions. Token is stored in the client's `localStorage`.

```
session_token    TEXT  PRIMARY KEY
account_id       TEXT  REFERENCES accounts(id)
created_at       INTEGER
expires_at       INTEGER
```

### account_password_reset_tokens

Single-use tokens for password reset emails. Marked used rather than deleted so the same token can't be reused.

```
id               TEXT  PRIMARY KEY
account_id       TEXT
token            TEXT  UNIQUE
expires_at       INTEGER
used_at          INTEGER
created_at       INTEGER
```

### monitored_wallets

Wallets the account is watching (someone else's wallet, or their own, for alert purposes). Alert rules are attached here, not to `account_wallets`.

```
id               TEXT  PRIMARY KEY
account_id       TEXT  REFERENCES accounts(id)
user_wallet      TEXT               — the owner's own wallet
target_wallet    TEXT               — wallet being monitored
chain_id         INTEGER
created_at       INTEGER
```

### wallet_sync_state

Cursor tracking for the wallet indexer. One row per wallet. Updated after each sync run so subsequent runs pick up from where they left off.

```
wallet_address   TEXT  PRIMARY KEY
chain_id         INTEGER
last_synced_block INTEGER
last_synced_at   INTEGER
```

### wallet_token_lots

The FIFO lot ledger. Every acquisition event (buy, receive, LP withdraw-of-tokens) creates a row. Lots are consumed in order when tokens are sold. Unique index on `(wallet_address, chain_id, token_address, acquisition_tx_hash, acquisition_log_index)` — safe to re-insert on cursor resets via `INSERT OR IGNORE`.

```
id               TEXT  PRIMARY KEY
wallet_address   TEXT
chain_id         INTEGER
token_address    TEXT
acquisition_tx_hash  TEXT
acquisition_log_index INTEGER
acquisition_block    INTEGER
acquisition_timestamp INTEGER
quantity_total   REAL               — total tokens acquired in this event
quantity_remaining REAL             — decremented as tokens are sold
cost_basis_usd   REAL               — USD value at acquisition time
```

### wallet_token_pnl

Running PnL per (wallet, token) pair. Recomputed from the lot ledger on each sync. Used for the token holdings table and portfolio charts.

```
wallet_address   TEXT
token_address    TEXT
chain_id         INTEGER
token_symbol     TEXT
canonical_symbol TEXT
price_symbol     TEXT
quantity         REAL               — current balance
average_cost_basis_usd REAL
cost_basis_total_usd   REAL
realized_pnl_usd REAL
unrealized_pnl_usd REAL
last_price_usd   REAL
last_priced_at   INTEGER
updated_at       INTEGER
PRIMARY KEY (wallet_address, chain_id, token_address)
```

### protocol_snapshots

Point-in-time readings of DeFi protocol positions (Aave, Morpho). Written every 5 minutes by the snapshot service. The alert engine reads the latest row per wallet per protocol.

```
id               TEXT  PRIMARY KEY
monitored_wallet_id TEXT
protocol         TEXT               — 'aave' | 'morpho'
health_factor    REAL
collateral_usd   REAL
debt_usd         REAL
snapshot_at      INTEGER
```

### alert_rules

Configuration for what to watch and how to notify. Created via TOTP-gated API.

```
id               TEXT  PRIMARY KEY
monitored_wallet_id TEXT REFERENCES monitored_wallets(id)
account_id       TEXT  REFERENCES accounts(id)
protocol         TEXT
alert_type       TEXT               — 'health_factor' | 'collateral_price_drop' | 'borrow_rate_spike'
threshold_value  REAL
severity         TEXT               — 'warning' | 'danger' | 'critical'
delivery         TEXT               — 'email' | 'telegram' | 'both'
quiet_hours_start INTEGER            — 0–23 UTC hour
quiet_hours_end  INTEGER
created_at       INTEGER
```

### alert_history

Every fired alert. Used for the dashboard alert log and for cooldown enforcement (the alert engine checks the last `fired_at` for a rule before firing again).

```
id               TEXT  PRIMARY KEY
alert_rule_id    TEXT  REFERENCES alert_rules(id)
protocol         TEXT
health_factor    REAL
message          TEXT
fired_at         INTEGER
delivered_email  INTEGER  DEFAULT 0
delivered_telegram INTEGER DEFAULT 0
delivered_slack  INTEGER  DEFAULT 0
```

### lp_positions

One row per LP position lifetime (one NFT tokenId for CL, one pool address for V2). Acts as a materialised view over `lp_events` — running totals and current state are updated on each sync for fast dashboard reads. The event ledger (`lp_events`) is the source of truth for PnL numbers.

```
id               TEXT  PRIMARY KEY
account_id       TEXT  REFERENCES accounts(id)
wallet_address   TEXT
chain_id         INTEGER  DEFAULT 8453
protocol         TEXT               — 'uniswap_v3' | 'aerodrome_slipstream'
pool_address     TEXT
position_ref     TEXT               — NFT tokenId (CL) or 'v2-lp'
position_type    TEXT               — 'cl' | 'v2'
token0_address   TEXT
token1_address   TEXT
token0_symbol    TEXT
token1_symbol    TEXT
token0_decimals  INTEGER
token1_decimals  INTEGER
tick_lower       INTEGER            — CL only
tick_upper       INTEGER            — CL only
fee_or_spacing   INTEGER            — fee tier (Uniswap V3) or tick spacing (Slipstream)
status           TEXT               — 'open' | 'closed'
opened_at        INTEGER
closed_at        INTEGER
last_event_at    INTEGER
-- Running totals (recomputed from lp_events on each sync)
total_deposited_usd      REAL
total_withdrawn_usd      REAL
total_fees_collected_usd REAL
-- Current state (from on-chain reads)
current_liquidity        TEXT       — raw uint128
current_token0_amount    REAL
current_token1_amount    REAL
unclaimed_fees_token0    REAL
unclaimed_fees_token1    REAL
current_value_usd        REAL
unclaimed_fees_usd       REAL
-- Pre-computed PnL (from formulas in liquidityTracker.ts)
realized_pnl_usd         REAL
unrealized_pnl_usd       REAL
total_pnl_usd            REAL
fee_pnl_usd              REAL
hodl_value_usd           REAL       — HODL benchmark at current prices
il_usd                   REAL       — impermanent loss (negative = worse than holding)
il_pct                   REAL
-- Range context (CL only)
is_in_range              INTEGER    — 1 | 0
price_lower_usd          REAL
price_upper_usd          REAL
pool_price_token0        REAL
last_synced_at           INTEGER
UNIQUE (wallet_address, chain_id, protocol, pool_address, position_ref)
```

### lp_events

Immutable ledger. One row per on-chain LP event. Never updated after insert. `INSERT OR IGNORE` is safe — duplicate protection via `UNIQUE(position_id, tx_hash, log_index)`.

```
id               TEXT  PRIMARY KEY
position_id      TEXT  REFERENCES lp_positions(id) ON DELETE CASCADE
wallet_address   TEXT
chain_id         INTEGER
tx_hash          TEXT
log_index        INTEGER
block_number     INTEGER
block_timestamp  INTEGER
event_type       TEXT               — 'deposit' | 'withdraw' | 'collect'
token0_amount    REAL               — absolute quantities (always positive)
token1_amount    REAL
token0_price_usd REAL               — spot price at event block date
token1_price_usd REAL
value_usd        REAL               — token0_amount * price0 + token1_amount * price1
UNIQUE (position_id, tx_hash, log_index)
```

### lp_snapshots

One row per position per UTC day. Written by the daily cron and on each sync (ON CONFLICT DO UPDATE, so re-running the same day overwrites). Used for the LP position history chart.

```
id               TEXT  PRIMARY KEY
position_id      TEXT  REFERENCES lp_positions(id)
wallet_address   TEXT
chain_id         INTEGER
snapshot_date    TEXT               — 'YYYY-MM-DD'
current_value_usd REAL
unclaimed_fees_usd REAL
total_pnl_usd    REAL
hodl_value_usd   REAL
il_usd           REAL
token0_amount    REAL
token1_amount    REAL
pool_price_token0 REAL
is_in_range      INTEGER
UNIQUE (position_id, snapshot_date)
```

### account_portfolio_snapshots

One row per account per day. Total portfolio value (tokens + LP). Used for the portfolio value chart on the dashboard. Forward-only — no backfill for dates before the feature shipped.

```
account_id       TEXT
snapshot_date    TEXT               — 'YYYY-MM-DD'
total_value_usd  REAL
PRIMARY KEY (account_id, snapshot_date)
```

### system_kv

Generic key-value store for ops state. Currently one key: `'usage_alert'` — a warning string written by the D1 usage monitor, read by the dashboard to show a banner if approaching free-tier limits.

```
key              TEXT  PRIMARY KEY
value            TEXT
updated_at       INTEGER
```

### user_subscriptions / subscription_plans / subscription_payments

Billing tables. Defined but payment rail not yet wired. `getEffectivePlan` reads `user_subscriptions` and falls back to the hard-coded free plan if no active row exists.

---

## prime-metrics-prices (env.PRICE_DB)

Market data. Token prices, pool metadata. Shared across all users — no per-user data here.

**D1 database ID:** `ebfd3512-1025-4850-8749-6d18394439f0`  
**Migrations:** `packages/worker/migrations-prices/`

### asset_metadata

The authoritative token registry. One row per (chain_id, token_address). Drives which tokens get lot accounting and which get a price lookup.

```
chain_id         INTEGER
token_address    TEXT  LOWERCASE
symbol           TEXT
name             TEXT
decimals         INTEGER  DEFAULT 18
is_stablecoin    INTEGER  DEFAULT 0    — 1 = use $1.00, skip DexScreener
is_spam          INTEGER  DEFAULT 0    — 1 = exclude from everything
logo_url         TEXT
price_symbol     TEXT                  — key into token_prices (usually = symbol)
canonical_symbol TEXT
PRIMARY KEY (chain_id, token_address)
```

### token_prices

Daily close prices. High read volume — queried for every PnL calculation and LP event valuation.

```
token_symbol     TEXT    — matches asset_metadata.price_symbol
price_date       TEXT    — 'YYYY-MM-DD'
price_usd        REAL
PRIMARY KEY (token_symbol, price_date)
```

Written by `priceUpdater.ts` once daily. Historical prices were backfilled with `scripts/backfill-prices.mjs` (CoinGecko Pro `days=max` — full history back to each token's launch). INSERT OR IGNORE — re-runs don't overwrite.

### liquidity_pools

Pool metadata (addresses, fee tiers, token pairs). Populated by earlier migration; not actively written by current cron.

---

## Migration history (defi-alerts-db)

| # | File | Key change |
|---|---|---|
| 001 | `init.sql` | `users`, `monitored_wallets`, `alert_rules`, `alert_history`, `protocol_snapshots` |
| 002 | `token_prices.sql` | `token_prices` table (now in PRICE_DB, not here) |
| 003 | `token_registry.sql` | `tokens` table + initial BTC/ETH/SOL/AERO rows |
| 004 | `pnl_tracker.sql` | `asset_metadata`, `wallet_sync_state`, `wallet_token_lots`, `wallet_token_pnl` |
| 005 | `token_base_addresses.sql` | `tokens.base_address` column + unique index |
| 006 | `account_subscriptions.sql` | Adds `username`/`password_hash` to users; creates billing tables |
| 007 | `account_identity.sql` | Full auth overhaul: `accounts`, `account_wallets`, `sessions` replace `users` |
| 008 | `liquidity_pool_pnl.sql` | Old 4-table LP schema (replaced by 017) |
| 009 | `account_profiles_and_resets.sql` | Profile fields + `account_password_reset_tokens` |
| 010 | `profile_media_and_token_logos.sql` | `avatar_url`, `logo_url` |
| 011 | `portfolio_snapshots.sql` | `account_portfolio_snapshots` |
| 012a | `base_ecosystem_pool_tokens.sql` | Seeds 67 Base tokens into `tokens` |
| 012b | `system_kv.sql` | `system_kv` table for usage monitor banner |
| 014 | `drop_pool_price_indexer.sql` | Drops pool-price tables replaced by DexScreener |
| 015 | `cl_position_range_columns.sql` | Adds range columns to old LP snapshot table (pre-017) |
| 016 | `lots_unique_constraint.sql` | Unique index on `wallet_token_lots` — dedup on cursor resets |
| 017 | `lp_pnl_rebuild.sql` | Drops old 4-table LP schema; creates `lp_positions`, `lp_events`, `lp_snapshots` |

> Migration 013 was written and then deleted; 014 drops the tables 013 created. No gap in the schema.
