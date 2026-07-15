# Prime Metrics

Wallet tracking for Base. Real FIFO profit/loss on token trades, pool performance vs. just holding, and DeFi loan safety alerts.

## Live

| | |
|---|---|
| **Frontend** | https://defi-alert-frontend.pages.dev |
| **Worker API** | https://defi-alert-worker.aj-ryder.workers.dev |
| **User DB** | Cloudflare D1 `defi-alerts-db` — accounts, sessions, wallets, positions, alerts |
| **Prices DB** | Cloudflare D1 `prime-metrics-prices` — token prices, pool metadata |

## Repo layout

```
productv1/
├── packages/
│   ├── worker/          Cloudflare Worker — API + cron jobs
│   └── frontend/        Next.js app — Cloudflare Pages
├── scripts/             Deploy scripts (Node)
├── docs/                Design docs, changelog
└── assets/              Logos
```

## Documentation

| Doc | What it covers |
|---|---|
| [packages/worker/WORKER.md](packages/worker/WORKER.md) | Worker architecture — cron schedule, services, fetchers, auth, operator endpoints |
| [packages/worker/DATABASE.md](packages/worker/DATABASE.md) | Both D1 databases — every table, what lives where and why, migration history |
| [packages/worker/BACKEND_FLOWS.md](packages/worker/BACKEND_FLOWS.md) | End-to-end data flows — wallet indexing, price pipeline, LP tracking, alert engine |
| [packages/frontend/FRONTEND.md](packages/frontend/FRONTEND.md) | Frontend architecture — routes, shared components, auth context, API client |
| [docs/API.md](docs/API.md) | Full API reference — every route, auth method, request/response shape |

## Deploy

```bash
pnpm deploy:worker     # Worker only
pnpm deploy:frontend   # Build + Cloudflare Pages
pnpm deploy:all        # Both
```

Root `.env` (gitignored) needs `CLOUDFLARE_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
Worker secrets live in Cloudflare (set via `wrangler secret put`) — see [WORKER.md](packages/worker/WORKER.md#secrets).

Database migrations:
```bash
npx wrangler d1 execute defi-alerts-db         --file=packages/worker/migrations/<file>.sql       --remote
npx wrangler d1 execute prime-metrics-prices   --file=packages/worker/migrations-prices/<file>.sql --remote
```
