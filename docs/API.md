# API Reference

All routes are served by the Cloudflare Worker at `https://defi-alert-worker.aj-ryder.workers.dev`.

---

## Auth

Two auth mechanisms. Both carry credentials in headers, not cookies.

**Session auth** — for user-facing routes.  
Header: `Authorization: Bearer <session_token>`  
Token is returned by `POST /api/auth/login` and stored client-side in `localStorage`.

**TOTP auth** — for operator-only routes.  
Header: `x-api-code: <6-digit code>`  
Code rotates every 60 seconds, derived from `API_SECRET`. Generate: `API_SECRET=<seed> node packages/worker/scripts/api-code.mjs`.

---

## Account and auth routes

### `POST /api/accounts/register`
Create a new account.  
Body: `{ email, password, username? }`  
Returns: `{ account_id, session_token }`

### `POST /api/auth/login`
Log in with email + password.  
Body: `{ email, password }`  
Returns: `{ account_id, session_token }`

### `POST /api/auth/logout`
Auth: Session  
Invalidates the current session token.  
Returns: `{ ok: true }`

### `GET /api/me`
Auth: Session  
Returns the current account profile including linked wallets and effective plan.  
Returns: `AccountProfile`

### `PATCH /api/accounts/:id/profile`
Auth: Session (must be own account)  
Update profile fields.  
Body: any subset of `{ display_name, bio, timezone, website_url, avatar_url, username }`  
Returns: updated `AccountProfile`

### `POST /api/accounts/:id/wallets`
Auth: Session (must be own account)  
Link a wallet to the account for tracking.  
Body: `{ wallet_address, label? }`  
Returns: `{ wallet_id }`

### `DELETE /api/accounts/:id/wallets/:wallet`
Auth: Session (must be own account)  
Unlink a wallet.  
Returns: `{ ok: true }`

### `POST /api/auth/forgot-password`
Request a password reset email.  
Body: `{ email }`  
Returns: `{ ok: true }` (always — does not reveal whether the email exists)

### `POST /api/auth/reset-password`
Consume a reset token and set a new password.  
Body: `{ token, new_password }`  
Returns: `{ ok: true }`

### `POST /api/auth/change-password`
Auth: Session  
Body: `{ current_password, new_password }`  
Returns: `{ ok: true }`

---

## Dashboard and PnL routes

### `GET /api/accounts/:id/dashboard`
Auth: Session  
Main dashboard payload. Returns everything needed for the overview in one call.  
Returns:
```json
{
  "account_id": "...",
  "effective_plan_code": "free",
  "system_alert": null,
  "wallets": [{ "wallet_address": "...", "last_synced_block": 123, "last_synced_at": 1234567890 }],
  "monitored_wallets": [...],
  "latest_protocol_positions": [...],
  "recent_alerts": [...],
  "pnl_overview": {
    "token_positions": { "total_value_usd": 1234, "total_pnl_usd": 56, ... },
    "liquidity_positions": { "position_count": 2, "current_value_usd": 890, "total_pnl_usd": 12, ... }
  }
}
```

### `GET /api/accounts/:id/pnl/tokens`
Auth: Session  
All token holdings with cost basis and PnL. This is the Holdings tab data.  
Returns: `{ available: bool, rows: TokenPnlRow[], summary: {...} }`

### `GET /api/accounts/:id/pnl/tokens/:wallet/:token/history`
Auth: Session  
Daily PnL series for one (wallet, token) pair. Used by the token detail chart.  
Query: `?from=YYYY-MM-DD&to=YYYY-MM-DD`  
Returns: `{ points: [{ date, quantity, price_usd, market_value_usd, unrealized_pnl_usd, ... }] }`

### `GET /api/accounts/:id/pnl/tokens/:wallet/:token/lots`
Auth: Session  
FIFO lot ledger for one token — acquisition date, cost basis per lot, quantity remaining.  
Returns: `{ lots: TokenLotRow[] }`

### `GET /api/accounts/:id/pnl/liquidity`
Auth: Session  
All LP positions with PnL, IL, range data, and current token amounts.  
Returns: `{ available: bool, rows: LiquidityPnlRow[], summary: {...} }`

`LiquidityPnlRow` key fields:
```
position_id            — use as ?position= param on /dashboard/pool
position_type          — "cl" (concentrated liquidity) | "v2" (constant product)
status                 — "open" | "closed"
token0_symbol, token1_symbol
current_position_value_usd
current_unclaimed_fees_usd   — CL only (fees owed but not yet collected)
total_deposited_usd, total_withdrawn_usd, total_fees_collected_usd
hodl_benchmark_value_usd     — what the deposited tokens would be worth if just held
impermanent_loss_usd         — positive = pool beat holding; negative = pooling cost you
il_pct
total_pnl_usd
fee_pnl_usd
is_in_range            — 1/0, CL only
price_lower_usd, price_upper_usd   — USD price of token0 at tick bounds
pool_price_token0      — current pool exchange rate
current_token0_amount, current_token1_amount
```

### `GET /api/accounts/:id/pnl/liquidity/:position/history`
Auth: Session  
Daily snapshot series + event list for one LP position.  
Returns:
```json
{
  "available": true,
  "points": [{ "snapshot_at": 1234567890, "position_value_usd": 890, "hodl_benchmark_value_usd": 900, "il_usd": -10, "total_pnl_usd": 40 }],
  "events": [{ "tx_hash": "0x...", "event_type": "deposit", "token0_amount": 1.5, "value_usd": 300, ... }]
}
```

### `GET /api/accounts/:id/portfolio/history`
Auth: Session  
Daily total portfolio value (tokens + LP) for the portfolio value chart.  
Returns: `{ points: [{ snapshot_date, total_value_usd }], pct_change_24h }`

---

## Price routes

Public, no auth required.

### `GET /api/tokens`
All tokens in the registry with metadata.  
Returns: `{ tokens: [{ symbol, canonical_symbol, name, chain_id, token_address, is_stablecoin, logo_url }] }`

### `GET /api/prices/:symbol`
Daily price history for one token.  
Query: `?from=YYYY-MM-DD&to=YYYY-MM-DD` (optional; defaults to last 365 days)  
Returns: `{ symbol, prices: [{ date, price_usd }] }`

### `GET /api/prices/:symbol/latest`
Latest available price for one token.  
Returns: `{ symbol, price_usd, date }`

---

## Wallet sync

### `POST /api/wallets/:wallet/sync`
Auth: Session (wallet must be linked to or monitored by the session account)  
Triggers the full wallet indexer for one address — ERC-20 transfers, FIFO lots, token PnL, LP positions. Runs synchronously within the request; may take several seconds.  
Returns: `{ ok: true, synced_to_block: 12345678 }`

---

## Alert rules (TOTP-gated)

### `POST /api/alert-rules`
Auth: TOTP  
Create a new alert rule.  
Body:
```json
{
  "monitored_wallet_id": "...",
  "protocol": "aave",
  "alert_type": "health_factor",
  "threshold_value": 1.5,
  "severity": "danger",
  "delivery": "telegram",
  "quiet_hours_start": 22,
  "quiet_hours_end": 8
}
```
Returns: `{ rule_id }`

### `GET /api/alert-rules/:id`
Auth: TOTP  
Returns the rule and its associated wallet info.

### `DELETE /api/alert-rules/:id`
Auth: TOTP  
Returns: `{ ok: true }`

---

## Operator

### `POST /api/cron/run`
Auth: TOTP  
Manually trigger the full cron cycle (snapshot + alert engine + price update + wallet sync). Used for testing or after a cursor reset.  
Returns: `{ ok: true }`

---

## Error format

All errors return JSON:
```json
{ "error": "Human-readable message" }
```

Common status codes:
- `400` — bad request / validation failure
- `401` — missing or invalid auth
- `403` — valid auth but wrong account (e.g., accessing another user's data)
- `404` — resource not found
- `500` — unhandled server error (check Worker logs in Cloudflare dashboard)
