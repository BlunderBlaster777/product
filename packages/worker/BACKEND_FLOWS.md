# Backend Data Flows

How data moves through the system end-to-end. Each section follows one type of data from its source to what the frontend renders.

---

## 1. Token price pipeline

**Goal:** Every non-stablecoin Base token has a daily USD price in `token_prices` so that PnL calculations can value historical events at the price on that date.

### Initial seed (one-time)

`scripts/backfill-prices.mjs` — run manually when bootstrapping a fresh DB or adding a new token.

1. Reads `asset_metadata` from PRICE_DB to get all known token addresses.
2. For each non-stablecoin, calls `GET https://pro-api.coingecko.com/api/v3/coins/base/contract/{address}` to resolve a CoinGecko `coin_id`.
3. Calls `GET /coins/{id}/market_chart?vs_currency=usd&days=max&interval=daily` — returns full price history back to token launch.
4. Inserts into `token_prices` as multi-value INSERT OR IGNORE, 25 rows per statement (D1 variable limit is ~100 params; 25 × 3 = 75 is safe).

Result: 37,000+ rows across 122+ tokens, going back as far as 2015 (ETH) or 2017 (LINK).

### Daily update (00:10 UTC cron)

`services/priceUpdater.ts` → `fetchers/dexscreener.ts`

1. Reads all non-spam rows from `asset_metadata`.
2. Writes stablecoins (`is_stablecoin = 1`) at exactly `$1.00`.
3. Batches remaining addresses into groups of 30, calls DexScreener `tokens/v1/base/{addresses}`.
4. For each address, picks the pair with highest liquidity as the canonical price.
5. Upserts into `token_prices` with today's date, batched at 80 D1 statements per `env.DB.batch()` call.

DexScreener is free, no API key. Rate limit ~60 req/min — the 30-address batch keeps well under this.

---

## 2. Wallet indexing and token PnL

**Goal:** Track every ERC-20 token movement for a wallet, compute FIFO cost basis, and maintain a running PnL per (wallet, token).

### Trigger

- **Daily cron** (`20 0 * * *`): `syncAllWallets` in `walletIndexer.ts` — runs for every wallet in `account_wallets`.
- **Manual sync**: `POST /api/wallets/:wallet/sync` (session auth) — same code path, one wallet.

### Flow

```
wallet_sync_state  ←  read cursor (last synced block)
        ↓
erc20logs.ts  →  alchemy_getAssetTransfers (preferred) or eth_getLogs
        ↓
For each transfer:
  - Look up token in asset_metadata (by token_address, chain_id)
  - Classify as buy / sell / fee based on direction and token type
  - Build or consume a FIFO lot in wallet_token_lots
        ↓
Recompute running totals → wallet_token_pnl (one row per wallet+token)
        ↓
Advance cursor in wallet_sync_state
        ↓
syncWalletLiquidityPositions (liquidityTracker.ts)
```

### FIFO lot mechanics

Each `wallet_token_lots` row tracks `quantity_remaining` — how many tokens from that acquisition event are still held. When a sell transfer is processed:

1. Fetch open lots ordered by acquisition block (oldest first).
2. Consume lots until the sell quantity is satisfied.
3. Realized PnL for each lot consumed = `qty_consumed × (sell_price_usd − lot.cost_basis_usd)`.

Lots are INSERT OR IGNORE'd with a unique constraint on `(wallet_address, chain_id, token_address, acquisition_tx_hash, acquisition_log_index)`. This means the indexer is safe to rerun (e.g., after a cursor reset) without creating duplicate lots.

### RPC strategy

`fetchers/erc20logs.ts` tries:
1. **Alchemy** (`ALCHEMY_BASE_RPC_URL`): `alchemy_getAssetTransfers` — traces internal flows through DEX routers. Catches token acquisitions where the wallet is `msg.sender` but not the Transfer `from`/`to`. Paginates with `pageKey`, no block-range limit.
2. **Infura** (`INFURA_BASE_RPC_URL`): `eth_getLogs` with Transfer topic. Only catches direct transfers. 9,900 blocks per call (Infura cap = 10,000), chunked with cursor.
3. **Public RPC fallback**: Same as Infura but less reliable for archive depth.

---

## 3. LP position tracking

**Goal:** For each LP position the wallet has held, compute current value, fees, IL vs. HODL, and total PnL.

### Discovery

`liquidityTracker.ts` → `fetchWalletNftTransfersForContracts`

Scans ERC-721 Transfer logs on the two known position-manager contracts:
- Uniswap V3 NFPM: `0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1`
- Aerodrome Slipstream NFPM: `0xe1f8cd9AC4e4A65F54f38a5CdAfCA44f6dD68b53`

Uses Alchemy `alchemy_getAssetTransfers` with `category: ['erc721']` for full chain history without block-range limits. Falls back to 20 × 2M-block `eth_getLogs` windows covering all of Base history.

For each tokenId seen: if the last Transfer recipient is the wallet address → position is (or was) held.

### Per-position sync

For each held tokenId:

1. **`positions(tokenId)`** on-chain → liquidity, tick bounds, tokensOwed (unclaimed fees), token0/token1 addresses.
2. **`factory.getPool(token0, token1, feeOrSpacing)`** → pool contract address.
3. **`pool.slot0()`** → current sqrtPriceX96 and tick.
4. **`uniswapV3Math.getAmountsForLiquidity`** (pure math, no RPC) → current token0/token1 amounts.
5. **`getContractEvents`** → all IncreaseLiquidity, DecreaseLiquidity, Collect logs for this tokenId.
6. For each new event: look up block timestamp, look up historical token price from `token_prices` at that date, compute `value_usd`, insert into `lp_events`.
7. Recompute all PnL fields from the event ledger (see formulas in `WORKER.md`).
8. Upsert `lp_positions`. Insert/update `lp_snapshots` for today.

### What triggers what

| Trigger | What runs |
|---|---|
| `20 0 * * *` cron | Full wallet index → `syncWalletLiquidityPositions` at the end |
| `10 0 * * *` cron | `refreshAllLiquidityPositions` — revalues open positions at today's new prices (no re-scan of chain events) |
| `POST /api/wallets/:wallet/sync` | Same as daily cron, one wallet |

---

## 4. Alert engine

**Goal:** Fire notifications when a monitored wallet's Aave or Morpho health factor drops below a threshold.

### Every 5 minutes

```
monitored_wallets
        ↓
For each wallet (parallel):
  aave.ts   → getUserAccountData(walletAddress)
  morpho.ts → GraphQL positions query
        ↓
Write protocol_snapshots (one row per wallet per protocol)
        ↓
alertEngine.ts:
  Read alert_rules joined to wallets and accounts
  For each rule:
    Latest snapshot.health_factor < rule.threshold_value?
    Last alert_history.fired_at < 30 min ago? (cooldown)
    Current UTC hour outside quiet_hours? 
    → Fire: Telegram + email (both independent)
    → Write alert_history row
```

### Why 5 minutes

Health factor can move fast during market volatility. A 5-minute check gives enough time to act before liquidation while staying well within free-tier D1 quota (snapshot writes are ~2 rows per wallet per tick — cheap).

---

## 5. Portfolio snapshot

**Goal:** One total-portfolio-value data point per account per day, used for the portfolio value chart.

### Trigger

`recordDailyPortfolioSnapshots()` in `portfolio.ts`, called from `priceUpdater.ts` after the daily price update completes.

### How

Single grouped query per side:

```sql
-- Token side
SELECT aw.account_id, SUM(p.quantity * p.last_price_usd) AS token_value_usd
FROM account_wallets aw
LEFT JOIN wallet_token_pnl p ON p.wallet_address = aw.wallet_address
GROUP BY aw.account_id

-- LP side  
SELECT account_id, SUM(COALESCE(current_value_usd, 0)) AS lp_value_usd
FROM lp_positions
WHERE account_id IS NOT NULL AND status = 'open'
GROUP BY account_id
```

Sum per account → INSERT OR REPLACE into `account_portfolio_snapshots(account_id, snapshot_date, total_value_usd)`. Re-running later the same day overwrites today's row; history before today is immutable.

`recordPortfolioSnapshotForAccount` is the single-account version — called right after a manual wallet sync so the chart reflects the new data immediately rather than waiting for tomorrow's cron.

---

## 6. Request → response: dashboard load

What happens when the frontend calls `GET /api/accounts/:id/dashboard`:

1. `getSessionAccount` validates the `Authorization: Bearer` token → `accounts` row.
2. `getAccountTokenPnlSummary` → single aggregate query on `wallet_token_pnl` joined to `account_wallets`.
3. `getAccountLiquidityPnlSummary` → single aggregate query on `lp_positions`.
4. Two queries: recent `alert_history` rows, current `monitored_wallets`.
5. Latest `protocol_snapshots` per monitored wallet.
6. `system_kv['usage_alert']` — D1 usage banner (if any).
7. `wallet_sync_state` rows for all linked wallets.
8. Return everything in one JSON response. Total: ~7 D1 reads.

The heavy PnL queries (`/api/accounts/:id/pnl/tokens`, `/api/accounts/:id/pnl/liquidity`) are separate endpoints called by individual dashboard tabs, not the initial load.
