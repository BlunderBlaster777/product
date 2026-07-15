# Worker

Cloudflare Worker (`defi-alert-worker`). Single TypeScript file as entry point; splits into services, fetchers, lib, and notifications internally.

**Deployed at:** https://defi-alert-worker.aj-ryder.workers.dev  
**Source entry:** `src/index.ts`  
**Config:** `wrangler.toml`

---

## Cron schedule

Three triggers defined in `wrangler.toml`:

| Expression | Handler | What it does |
|---|---|---|
| `*/5 * * * *` | `snapshotAllWallets` → `runAlertEngine` | Reads Aave/Morpho positions, compares against alert rules, fires notifications. **No DB writes to PRICE_DB.** |
| `10 0 * * *` | `updateDailyPrices` | Fetches today's prices from DexScreener, writes to `token_prices`. Also runs `refreshAllLiquidityPositions` and `recordDailyPortfolioSnapshots`. |
| `20 0 * * *` | `syncAllWallets` | Replays ERC-20 transfer history for every linked wallet, computes FIFO lots + token PnL, then syncs LP positions. |

> **Billing constraint:** Price writes (`token_prices` INSERT) happen only in the `10 0` cron. They were previously also in the `*/5` handler, causing a $39 overage on a $5/month plan. Never add price writes back to the 5-minute handler.

Manual trigger (requires TOTP code):
```
POST /api/cron/run
x-api-code: <current 60-second TOTP>
```

---

## src/index.ts — entry point

All HTTP routing lives here. `fetch()` matches routes via `pathname.match()` regex, calls into lib/services, returns JSON. `scheduled()` dispatches to the three cron handlers by `controller.cron` value.

No framework — plain `if/else` over the URL. This is intentional: the worker is small enough that a router library adds complexity without value.

---

## services/

One file per background process. Services are called from `scheduled()` or from specific API routes — they never call each other except where `priceUpdater` calls `liquidityTracker` and `portfolio`.

### `snapshot.ts`

Runs every 5 minutes. Reads `monitored_wallets`, calls `getAavePosition` and `getMorphoPositions` in parallel for each wallet, writes a row to `protocol_snapshots`. Skips entirely if no `alert_rules` exist (saves RPC calls).

### `alertEngine.ts`

Runs every 5 minutes, after snapshot. Reads all alert rules joined to wallets and accounts. For each rule, compares the latest `protocol_snapshots` value against `threshold_value`. Applies two suppressions:
- **Cooldown:** 30-minute per-rule cooldown stored in `alert_history` (avoids spam during sustained dips).
- **Quiet hours:** `quiet_hours_start`/`quiet_hours_end` per rule — notifications are skipped in that UTC window.

Delivery: Telegram bot + Resend email. Each fires independently — one failing doesn't block the other. Slack is an optional ops mirror (`SLACK_WEBHOOK_URL`).

### `priceUpdater.ts`

Runs at 00:10 UTC. Reads all non-spam rows from `asset_metadata`, writes stablecoins at `$1.00`, fetches all others from DexScreener (30 addresses per call), upserts into `token_prices` in batches of 80 D1 statements. After prices are done, calls `refreshAllLiquidityPositions` (revalues open LP positions at today's prices) then `recordDailyPortfolioSnapshots`.

### `walletIndexer.ts`

Runs at 00:20 UTC. For each wallet in `account_wallets`:
1. Reads the cursor from `wallet_sync_state` (last synced block).
2. Fetches ERC-20 transfers since that block via `erc20logs.ts`.
3. Matches transfers to `asset_metadata` rows to identify tokens.
4. Builds FIFO lots into `wallet_token_lots` (INSERT OR IGNORE — duplicate-safe via unique index on tx_hash + log_index).
5. Recomputes running PnL into `wallet_token_pnl` from the lot ledger.
6. Advances the cursor.
7. Calls `syncWalletLiquidityPositions` from `liquidityTracker.ts`.

Also triggered manually via `POST /api/wallets/:wallet/sync` (requires session auth, wallet must be linked to that account).

### `liquidityTracker.ts`

Called from `walletIndexer` (per wallet) and `priceUpdater` (all wallets, daily).

**CL position discovery:** Scans ERC-721 Transfer logs on the two known position-manager contracts (Uniswap V3 NFPM, Aerodrome Slipstream NFPM — addresses in `lib/dexRegistry.ts`). Prefers Alchemy's `alchemy_getAssetTransfers` with `category: ['erc721']` for full chain history without block-range limits. Falls back to chunked `eth_getLogs` across 20×2M-block windows.

**Per tokenId:** Calls `positions(tokenId)` on-chain to get current liquidity, ticks, and owed tokens. Resolves the pool address via `factory.getPool()`. Reads `slot0()` for current price and tick.

**Events:** Fetches all `IncreaseLiquidity`, `DecreaseLiquidity`, and `Collect` logs for the tokenId. New events get a block timestamp lookup and are inserted into `lp_events` (INSERT OR IGNORE).

**PnL computation (from the event ledger):**
```
cost_basis          = SUM(deposit.value_usd)
proceeds            = SUM(withdraw.value_usd) + SUM(fee-only collect.value_usd)
realized_pnl        = proceeds − cost_basis
unrealized_pnl      = current_value − remaining_cost_basis
total_pnl           = realized_pnl + unrealized_pnl
fee_pnl             = fees_collected + unclaimed_fees_usd
hodl_value          = initial_token0_qty × price0 + initial_token1_qty × price1
il                  = current_value − hodl_value
```

Results written to `lp_positions` (upserted, one row per position lifetime), `lp_events` (immutable ledger), and `lp_snapshots` (one row per UTC day).

### `usageMonitor.ts`

Runs after the daily price update. Queries Cloudflare analytics API for today's D1 row reads and writes. If either exceeds 60% of the free-tier limit (5M reads / 100K writes), writes a warning to `system_kv['usage_alert']`. The dashboard reads this key and shows a banner.

---

## fetchers/

Network calls only. No D1 writes. Return normalized data for services to persist.

### `erc20logs.ts`

Two strategies depending on what RPC URLs are configured:

- **Alchemy path** (`ALCHEMY_BASE_RPC_URL` set): `alchemy_getAssetTransfers` with pagination (`pageKey`). Captures internal value flows through DEX routers that `eth_getLogs` misses. Fetches up to 30 pages (30,000 transfers) per direction per run.
- **Infura/public fallback**: `eth_getLogs` with the ERC-20 Transfer topic, chunked at 9,900 blocks per call (Infura cap = 10,000). Advances a cursor stored in `wallet_sync_state`.

Also exports `fetchWalletNftTransfersForContracts` used by the liquidity tracker (same two-strategy approach, but scoped to specific contract addresses and `category: ['erc721']`).

### `dexscreener.ts`

`GET https://api.dexscreener.com/tokens/v1/base/{addresses}` — up to 30 addresses per request. No API key. For each address, picks the pair with the highest liquidity as the canonical price. Called only by `priceUpdater.ts` during the daily cron.

### `aave.ts`

`getUserAccountData` on Aave V3 Pool (`0xA238Dd80C259a72e81d7e4664a9801593F98d1c5`, Base) via viem `readContract`. Returns `{ healthFactor, collateralUsd, debtUsd, hasPosition }`.

### `morpho.ts`

GraphQL query to `https://blue-api.morpho.org/graphql` for a wallet's borrow positions. Returns one `Position` object per market (keyed by `uniqueKey`).

---

## lib/

Shared logic called by both API routes and services.

### `accounts.ts`

Account CRUD: `createAccount`, `getAccountById`, `getAccountByWallet`, `buildAccountProfile`, `linkWalletToAccount`, `listAccountWallets`, `resolveAccountIdFromWallet`. Input normalization helpers (`normalizeEmail`, `normalizeUsername`, `isValidEmail`, etc.).

### `auth.ts`

- **Password hashing:** PBKDF2-SHA256, 100,000 iterations, 16-byte random salt, Web Crypto only (no Node APIs).
- **Sessions:** `createSession` generates a random token, stores it in `sessions` with a TTL. `getSessionAccount` reads the `Authorization: Bearer <token>` header and joins `sessions → accounts`.
- **Password reset:** Single-use tokens stored in `account_password_reset_tokens` with expiry.

### `portfolio.ts`

All aggregation queries over the PnL tables. Key exports:

| Function | What it queries |
|---|---|
| `getAccountDashboard` | Calls `getAccountTokenPnlSummary` + `getAccountLiquidityPnlSummary`, adds monitored wallets and recent alerts |
| `getAccountTokenPnl` | `wallet_token_pnl` joined to `asset_metadata` — token holdings with cost basis and unrealized PnL |
| `getAccountLiquidityPnl` | `lp_positions` — all LP positions with PnL, IL, and range data |
| `getAccountLiquidityPositionHistory` | `lp_snapshots` (chart series) + `lp_events` (event list) for one position |
| `recordDailyPortfolioSnapshots` | Sums token + LP values per account, upserts into `account_portfolio_snapshots` |

### `subscriptions.ts`

Hard-coded plan catalog (free/pro/max). `getEffectivePlan` reads `user_subscriptions`, falls back to free. No payment rail is wired — billing is planned but not implemented.

### `totp.ts`

RFC 6238 TOTP on Web Crypto, 60-second step, ±1 window. Guards every operator-only endpoint (`/api/cron/run`, `/api/alert-rules`). To generate a code: `API_SECRET=<seed> node packages/worker/scripts/api-code.mjs`.

### `client.ts`

Builds a viem `PublicClient` for Base mainnet. RPC priority: `ALCHEMY_BASE_RPC_URL` → `INFURA_BASE_RPC_URL` → `BASE_RPC_URL` (plain var) → public fallbacks.

### `dexRegistry.ts`

Hardcoded on-chain addresses for CL DEX deployments on Base. `CL_PROTOCOLS` maps protocol name → factory address + position-manager address + pool discriminator (`fee` for Uniswap V3, `tickSpacing` for Aerodrome Slipstream). Addresses confirmed against Basescan before hardcoding.

### `uniswapV3Math.ts`

Pure math for computing token amounts from a CL position given sqrtPriceX96 and tick bounds. `getSqrtRatioAtTick(tick)` and `getAmountsForLiquidity(sqrtPrice, sqrtLower, sqrtUpper, liquidity)`. Used by `liquidityTracker.ts` to compute current `token0`/`token1` amounts without an additional RPC call.

---

## notifications/

| File | Transport | Trigger |
|---|---|---|
| `email.ts` | Resend API — `RESEND_API_KEY`, `FROM_EMAIL` | Alert engine, password reset |
| `telegram.ts` | Telegram Bot API — `TELEGRAM_BOT_TOKEN` | Alert engine |
| `slack.ts` | Incoming webhook — `SLACK_WEBHOOK_URL` | Alert engine (ops mirror, optional) |

Each fires independently. A failure in one does not prevent the others from running.

---

## Auth model

Two auth modes for API routes:

**Session auth** — for user-facing routes. `Authorization: Bearer <session_token>` header. Token is created on login, stored in `sessions`, read by `getSessionAccount`. The frontend stores the token in `localStorage`.

**TOTP auth** — for operator-only routes (`/api/cron/run`, `/api/alert-rules/*`). `x-api-code: <6-digit code>` header. Code is a 60-second rotating TOTP derived from `API_SECRET`. No session required.

---

## Secrets

Set via `wrangler secret put <NAME>`. Never in any file.

| Secret | Required | Purpose |
|---|---|---|
| `API_SECRET` | Yes | Base32 TOTP seed for operator endpoints |
| `RESEND_API_KEY` | Yes | Transactional email |
| `FROM_EMAIL` | Yes | Sender address for Resend |
| `TELEGRAM_BOT_TOKEN` | Yes | Alert delivery |
| `ALCHEMY_BASE_RPC_URL` | Recommended | Archive-depth RPC, full ERC-20/NFT history |
| `INFURA_BASE_RPC_URL` | Recommended | Fallback archive node |
| `SLACK_WEBHOOK_URL` | Optional | Ops notification mirror |
| `CLOUDFLARE_ACCOUNT_ID` | Optional | D1 usage monitor |
| `CLOUDFLARE_API_TOKEN` | Optional | D1 usage monitor |
