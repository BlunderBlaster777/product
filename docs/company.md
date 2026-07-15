# Prime Metrics

## What we're about

Prime Metrics exists because every other wallet tracker shows you a current-value snapshot and calls it portfolio tracking. That's not enough to actually understand what's happening with your money on-chain. We show you the numbers that matter: real cost-basis profit/loss, what pooling is actually costing you compared to just holding, and whether your borrow position is drifting toward liquidation — before it gets there.

We're not trying to be a multi-chain everything-dashboard. We picked Base, we're doing it right, and we'll expand only once Base is genuinely solid.

---

## The problem with the free trackers

Open most wallet trackers and you get one number: what your tokens are worth right now. That tells you nothing about whether you're actually up or down, because it ignores when and at what price you acquired what you're holding.

It's even worse for liquidity positions — a single blended number that mixes trading fees earned with pooling losses into one figure hides the thing you most need to see: is this pool actually beating just holding the two tokens?

And almost nothing watches your lending positions for you. A health factor can drift for days before a liquidation event, and by the time you notice on your own, it's often too late to react calmly.

---

## What we actually build

**Real cost-basis profit/loss, not a snapshot.** Every acquisition is recorded as its own lot with its own cost basis. Disposals consume the oldest lots first — the same method that holds up at tax time, not a guess based on average cost or current value minus what you happen to hold today.

**Pooling cost vs. just holding, separated from fees.** Every LP position is tracked against a benchmark — what you'd have if you'd just held the two tokens instead of providing liquidity. That gap is reported as its own number, not buried inside a single confusing figure.

**Health-factor alerts before liquidation, not after.** Aave and Morpho lending positions are checked every 5 minutes and alerts fire while there's still time to act.

---

## Who this is for

People who actually use DeFi past the "buy and hold" stage — wallets with real transaction history, LP positions, and borrow positions. If you've ever opened a tracker, seen one number, and still had no idea whether a position was working for you, this is built for that exact moment.

---

## How we think about this

**Read-only, no exceptions.** We only read public on-chain data for addresses you explicitly link. Nothing in this product can sign a transaction or move funds. We will never ask for a private key or seed phrase.

**Honest about what we don't know yet.** When we can't get reliable data — an incomplete on-chain history scan, a protocol we haven't built support for — we show that the data is missing, not a number that looks confident and is actually wrong.

**One chain, done right, before the next one.** Base only, for now.

---

## Current state (as of July 2026)

- Live at `https://defi-alert-frontend.pages.dev`
- Free plan: 1 wallet, daily sync, current value tracking
- Pro ($15/mo): up to 5 wallets, faster sync, full PnL history, alert delivery, CSV export
- Max ($45/mo): up to 20 wallets, 15-minute sync, advanced analytics
- Stripe billing: planned, not yet built (see `billing-plan.md`)
- Base chain only — Uniswap V2/V3, Aerodrome, Aave V3, Morpho
