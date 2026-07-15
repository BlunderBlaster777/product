# Frontend

Next.js app, statically exported and deployed to Cloudflare Pages.

**Live at:** https://defi-alert-frontend.pages.dev  
**Framework:** Next.js (App Router, static export)  
**Theme:** Dark "Luminary" — Montserrat font, near-black gradient background, glass-panel cards  
**API backend:** Cloudflare Worker at `NEXT_PUBLIC_API_URL`

---

## Route structure

All routes live in `src/app/`. Dashboard routes are nested under `dashboard/` with a shared layout.

| Route | File | What it renders |
|---|---|---|
| `/` | `app/page.tsx` | Landing page — hero, feature panels, pricing preview, FAQ |
| `/login` | `app/login/page.tsx` | Login / register / forgot-password tabs |
| `/pricing` | `app/pricing/page.tsx` | Plan cards fetched from `/api/plans` |
| `/privacy`, `/terms` | `app/privacy/page.tsx` etc. | Static legal pages |
| `/reset-password` | `app/reset-password/page.tsx` | Password reset flow (reads `?token=` param) |
| `/dashboard` | `app/dashboard/page.tsx` | Portfolio overview — stat cards, holdings table, LP pools table, portfolio chart |
| `/dashboard/token` | `app/dashboard/token/page.tsx` | One token — PnL history chart, cost-basis lots table, CSV export |
| `/dashboard/pool` | `app/dashboard/pool/page.tsx` | One LP position — value chart, event list, range bounds, IL stats |
| `/dashboard/account` | `app/dashboard/account/page.tsx` | Profile settings, linked wallets, monitored wallets |
| `/dashboard/alerts` | `app/dashboard/alerts/page.tsx` | Alert rules creation + active rules + alert history |
| `/dashboard/settings` | `app/dashboard/settings/page.tsx` | Password change |

### Dashboard layout (`app/dashboard/layout.tsx`)

Wraps all `/dashboard/*` routes. Renders the sidebar (nav links, account badge, plan display), the mobile top bar, and handles the auth gate — redirects unauthenticated users to `/login`.

---

## Auth flow

Auth state lives in `src/lib/auth-context.tsx`. A React context provider wraps the entire app (in `app/layout.tsx`).

**Session token** is stored in `localStorage` as `defi_alert_session_token`. On mount, the provider reads the token and calls `GET /api/me` to validate it. If the call returns 401, the token is cleared and the user is treated as logged out.

```
login(email, password)
  → POST /api/auth/login
  → store session_token in localStorage
  → set account state

refresh()
  → GET /api/me (with stored token in Authorization header)
  → update account state

logout()
  → POST /api/auth/logout
  → clear localStorage token
  → clear account state
```

The dashboard layout checks `account` from the auth context. If null after loading is done, it redirects to `/login`.

---

## API client (`src/lib/api.ts`)

Thin fetch wrapper. All requests go to `NEXT_PUBLIC_API_URL` (set in `.env.local`).

```ts
api.get<T>(path, requiresAuth?)      // GET — attaches Authorization header if requiresAuth
api.post<T>(path, body, requiresAuth?)
api.patch<T>(path, body, requiresAuth?)
api.del<T>(path, requiresAuth?)
```

On non-2xx responses, throws `ApiError` with `.status` and `.detail` (parsed from the JSON body's `error` field, or the status text as fallback). Components catch this to show inline error messages.

Session token is read from `localStorage` automatically when `requiresAuth` is true.

---

## Shared components (`src/components/`)

### `charts.tsx`

ApexCharts-based chart components. Key exports:
- `PortfolioValueChart` — area chart of `account_portfolio_snapshots` data
- `PnlBarChart` — realized vs. unrealized PnL by token
- `fmtUsd(n)` — shared currency formatter used across many pages

Also exports `CARD_CLASS` and other Tailwind class strings for the dark theme card style.

### `token-charts.tsx`

Token-specific and LP-specific charts:
- `TokenPriceHistoryChart` — line chart of daily prices for one token
- `LiquidityPositionHistoryChart` — area chart of LP position value + HODL benchmark over time
- `LiquidityPositionEventsList` — table of deposit/withdraw/collect events for one LP position

### `form-input.tsx`

Labeled `<input>` with inline validation error display. Used on login, account settings, and alert creation forms.

### `toast.tsx`

Toast notification. Imported by pages that need user feedback on form submissions (account save, wallet link, etc.).

### `live-badge.tsx`

Pulsing "Live" badge with `lastUpdated` timestamp. Shown on the token and pool detail pages where data auto-refreshes.

### `sync-waiting-screen.tsx`

Full-screen splash shown while a wallet is indexing for the first time. Auto-hides after 10 seconds. Dismissal is persisted in `localStorage` keyed by account ID so it only shows once per account.

### `landing/`

Components used only on the `/` landing page:
- `nav.tsx` — top navigation bar with scroll-aware background
- `hero-grid.tsx` — animated CSS grid in the hero section
- `counter.tsx` — animated number count-up
- `faq-accordion.tsx` — expand/collapse FAQ items
- `reveal.tsx` — IntersectionObserver-based scroll reveal wrapper
- `scroll-progress-panels.tsx` — scroll-driven feature demonstration panels

---

## Shared lib (`src/lib/`)

### `types.ts`

All TypeScript interfaces that mirror the worker's API response shapes. If the worker's API response changes, update here too. Key interfaces:

| Interface | What it represents |
|---|---|
| `AccountProfile` | `GET /api/me` response — account fields + wallets + plan |
| `DashboardResponse` | `GET /api/accounts/:id/dashboard` — all overview data |
| `TokenPnlRow` | One token in the holdings table |
| `LiquidityPnlRow` | One LP position — PnL, IL, range data, token amounts |
| `LiquidityPositionHistoryResponse` | Snapshot chart series + event list for one position |
| `AlertRuleRow` / `AlertHistoryRow` | Alert configuration and fired-alert records |
| `PortfolioHistoryResponse` | Daily total portfolio value series |

### `ui.ts`

Shared Tailwind class string constants so card/button styles are defined once. `CARD`, `BUTTON_PRIMARY`, `BUTTON_SECONDARY`, `BUTTON_DANGER`. Import these instead of repeating the glass-card class string on every page.

### `use-polling.ts`

`usePolling(callback, intervalMs, deps)` — fires `callback` immediately, then every `intervalMs`. Uses `useEffectEvent` for a stable callback reference so the interval doesn't reset on every render. Used by the token and pool detail pages to refresh data without a full page navigation.

### `validation.ts`

Client-side validators returning `string | null` (null = valid). `validateEmail`, `validatePassword`, `validateWalletAddress`, `validateUsername`, `validateDisplayName`, `validateBio`, `validateTimezone`, `validateWebsiteUrl`, `validateAvatarUrl`. All pages that accept user input use these before calling the API.

---

## Theme

Global CSS tokens are defined in `src/app/globals.css` under `@theme inline` (Tailwind v4). Key custom colors:

| Token | Usage |
|---|---|
| `--color-app-bg` | Page background (near-black) |
| `--color-panel` | Card/panel background (translucent dark) |
| `--color-panel-border` | Card border |
| `--color-ivory` | Primary text |
| `--color-ivory-muted` | Secondary text |
| `--color-slate-warm` | Tertiary text, labels |
| `--color-slate-light` | Subtle text, dividers |

These generate Tailwind utilities automatically: `bg-panel`, `text-ivory`, `border-panel-border`, etc. Don't scatter raw hex values in component files — use the generated utilities.

The landing page has its own scoped styles in `src/app/landing.css` (grain texture, hero grid mask, ticker keyframes, scroll reveal animations). These are landing-page-only and do not apply to the dashboard.

---

## Build and deploy

```bash
# Local dev (connects to live worker)
cd packages/frontend
cp .env.local.example .env.local   # set NEXT_PUBLIC_API_URL
pnpm dev

# Deploy
pnpm deploy:frontend    # from repo root — builds and pushes to Cloudflare Pages
```

The build is a static export (`output: 'export'` in `next.config.ts`). No server-side rendering — all API calls happen client-side against the worker.
