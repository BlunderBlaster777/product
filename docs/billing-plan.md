# Stripe Billing — Implementation Plan

## Status

**Not started.** Waiting on Stripe account setup (two prices created, API keys, webhook secret) before any code is written.

---

## Context

The product already has a full plan-tier model (Free / Pro / Max) enforced via `getEffectivePlanCode` in [subscriptions.ts](../packages/worker/src/lib/subscriptions.ts). The schema has `user_subscriptions` keyed by `account_id`. No payment rail is wired up yet — the on-chain USDC path was planned but never built.

Decision: fiat monthly billing via Stripe. No SDK — raw `fetch()` against the Stripe REST API (same pattern as Resend email, CoinGecko).

---

## Prerequisites (manual, before writing code)

1. Create Stripe account, get test-mode secret key.
2. Create two recurring Products/Prices in the Stripe Dashboard:
   - **Pro** — $15/month
   - **Max** — $45/month
   - Note both `price_...` IDs.
3. Deploy the webhook route (step below), then register it in Stripe Dashboard:
   - URL: `https://defi-alert-worker.aj-ryder.workers.dev/api/billing/webhook`
   - Events: `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`
   - Note the signing secret.

---

## Schema changes (`011_stripe_billing.sql`)

1. `accounts`: add `stripe_customer_id TEXT` (nullable).
2. `user_subscriptions`: rebuild table to widen `payment_source` CHECK (add `'stripe'`) and add columns `stripe_subscription_id TEXT`, `stripe_price_id TEXT`, `amount_cents INTEGER`, `currency TEXT DEFAULT 'usd'`. Also relax `user_wallet` to nullable (fiat signups may have no wallet).
3. `subscription_payments`: `ALTER TABLE ADD COLUMN` for `stripe_invoice_id TEXT`, `stripe_payment_intent_id TEXT`, `amount_cents INTEGER`, `currency TEXT`. Add unique index on `stripe_invoice_id` for idempotent webhook replay.

---

## New worker lib: `src/lib/stripe.ts`

- `createCheckoutSession(env, { accountId, planCode, customerEmail, stripeCustomerId })` — POST `/v1/checkout/sessions`, returns `{ id, url }`
- `createBillingPortalSession(env, { customerId, returnUrl })` — POST `/v1/billing_portal/sessions`, returns `{ url }`
- `mapPriceIdToPlanCode` / `mapPlanCodeToPriceId` — lookup using `STRIPE_PRICE_ID_PRO` / `STRIPE_PRICE_ID_MAX` env vars
- `verifyStripeWebhookSignature(secret, rawBody, sigHeader)` — hand-rolled HMAC-SHA256 on Web Crypto (same approach as `lib/totp.ts`); rejects timestamps older than 5 minutes

---

## New env vars / secrets

| Name | Type |
|---|---|
| `STRIPE_SECRET_KEY` | Secret |
| `STRIPE_WEBHOOK_SECRET` | Secret |
| `STRIPE_PRICE_ID_PRO` | Plain var |
| `STRIPE_PRICE_ID_MAX` | Plain var |

---

## New routes (`index.ts`)

- `POST /api/accounts/:id/billing/checkout` — session auth. Body `{ plan_code }`. Creates Stripe customer on first use, returns `{ url }` for redirect.
- `POST /api/accounts/:id/billing/portal` — session auth. Returns `{ url }` for Stripe-hosted portal (cancel, card update, invoice history).
- `POST /api/billing/webhook` — no session/TOTP auth (trusted via signature). Read raw body **before** JSON parsing. Switch on `event.type`:
  - `checkout.session.completed` → upsert `user_subscriptions` with `status='active'`
  - `customer.subscription.updated` → re-upsert, map Stripe status to `active`/`grace`/`canceled`
  - `customer.subscription.deleted` → set `status='canceled'`
  - `invoice.paid` → `INSERT OR IGNORE` into `subscription_payments`
  - `invoice.payment_failed` → set `status='grace'`, best-effort send payment failure email

---

## Frontend changes

- `dashboard/settings/page.tsx`: add "Plan & Billing" section showing current plan, Upgrade buttons per tier, and "Manage billing" button (Stripe portal).
- On return from Checkout (`?billing=success`): show toast, call `refresh()` from auth-context to repull `/api/me`.

---

## Verification

1. `npx tsc --noEmit` after adding routes/lib.
2. `wrangler dev` + `stripe listen --forward-to localhost:8787/api/billing/webhook` to test webhook events locally.
3. Full test-mode run: register → Upgrade to Pro → Stripe Checkout (card `4242 4242 4242 4242`) → confirm plan updates → open portal → cancel → confirm status flips.
4. `pnpm build` on frontend to confirm settings page changes build cleanly.
