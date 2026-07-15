# Recent Changes

## 2026-07-06

### DexScreener backend + fresh database foundation

Replaced the paid CoinGecko Pro + Infura RPC stack with free APIs only.

**Deleted:**
- `src/fetchers/coingecko.ts` — CoinGecko Pro fetcher (required paid API key)
- `src/services/poolPriceIndexer.ts` — on-chain price indexer via Infura RPC batch calls
- Migration `013_pool_price_index.sql` and the three tables it created (`known_pools`, `pool_daily_state`, `pool_derived_token_prices`) — dropped via `014_drop_pool_price_indexer.sql`
- All Python backfill scripts (`backfill_onchain_prices.py`, `backfill_prices.py`, `backfill_token_addresses.py`, `discover_top_tokens.py`)

**Added:**
- `src/fetchers/dexscreener.ts` — fetches current USD prices via DexScreener free API (30 addresses/call, 60 req/min, no auth). Picks the highest-liquidity pair per address.
- `src/services/priceUpdater.ts` (rewritten) — reads `asset_metadata`, writes stablecoins at $1.00, fetches non-stablecoins from DexScreener, batches D1 writes at 80/batch. ~200 reads + ~100 writes per daily run.
- `scripts/seed_tokens.mjs` — discovers top Base tokens from GeckoTerminal trending pools (10 pages), batch-fetches token details, writes to `asset_metadata` + `tokens`. 125 tokens seeded.
- `scripts/backfill_prices.mjs` — backfills daily OHLCV from GeckoTerminal (free, no key) from 2023-01-01. 19,475 rows written across 125 tokens.

**Full database reset:** both D1 databases wiped (data only, schema preserved) to start clean.

**Cron:** `COINGECKO_API_KEY` removed from worker secrets; price cron still runs once daily at `10 0 * * *`.

---

## 2026-07-02

### D1 billing spike — service paused and fixed

A runaway cron caused millions of D1 row operations over June 30–July 1, triggering ~$39 in overage on a $5/month plan. Root cause: `updateDailyPrices()` was called on every `*/5` cron tick (288×/day) in addition to its daily `10 0 * * *` slot.

**Fix:** removed `updateDailyPrices` from the 5-minute handler. The `*/5` cron now only runs `snapshotAllWallets` + `runAlertEngine`. Price updates run once daily at 00:10 UTC only. Deployed as version `598da1f4`.

**Rule going forward:** never add D1 writes to the 5-minute cron without explicitly budgeting the row-op cost (288 runs/day × writes/run × rows affected).

---

### Known pools expanded

Added 4 new pools to `known_pools` in `prime-metrics-prices` via `wrangler d1 execute`. Total: 21 pools with verified EVM addresses. The remaining entries in `docs/pools.json` either have no on-chain contract address or use non-standard Aerodrome pool IDs that can't be indexed via `eth_call`.

---

### Wallet sync reliability hardening (prior cycle)

- RPC selection now prioritises `BASE_RPC_URL` → `INFURA_BASE_RPC_URL` → public fallback with `eth_blockNumber` health checks.
- Archive-range errors (403 / provider restriction) converted to non-fatal paths — sync advances state rather than crashing.
- Block timestamp fetch failures on archive-restricted endpoints are non-fatal.
- Sync status values aligned to valid DB enum (`running`, `idle`, `error`).

---

### Liquidity tracker + pool PnL fixes (prior cycle)

- Closed positions no longer show stale HODL benchmark / IL / PnL values.
- Summary metrics aggregate open positions only.
- Zero-state snapshots added for closed positions to prevent stale latest-snapshot joins.

---

### Dashboard indexing UX (prior cycle)

- Indexing splash auto-hides after 10 seconds maximum.
- Dismissal is persisted per account in localStorage.
- Poll cadence tuned for faster updates while sync is in progress.

---

### Two-database split (prior cycle)

Migrated price data out of `defi-alerts-db` into a dedicated `prime-metrics-prices` D1 database. All price reads/writes now go through the `PRICE_DB` binding. User data (accounts, wallets, PnL lots, positions, sessions) stays in `defi-alerts-db` via the `DB` binding.

---

### Wallet sync: Alchemy → Infura eth_getLogs (prior cycle)

Replaced `alchemy_getAssetTransfers` with standard `eth_getLogs` (ERC-20 Transfer topic) via Infura. New wallets start from block ~40,000,000 (≈ Jan 1 2026) instead of block 0. Block chunk size: 9,900 (Infura free tier limit).

---

### Full UI rebrand: Prime Metrics / Luminary theme (prior cycle)

- Product renamed from "DeFi Alert Tool" to "Prime Metrics".
- All pages rebuilt with dark "Luminary" theme: near-black background, glass-panel cards, Montserrat font, ivory/slate text palette.
- Plain-English copy throughout — all FIFO/HODL/impermanent-loss jargon replaced.
- Wireframe cube/hexagon SVG logo at `#aca696`.
