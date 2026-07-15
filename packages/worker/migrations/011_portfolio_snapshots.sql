-- One row per account per calendar day, recording total portfolio value
-- (token holdings + LP positions) at the time of the daily price-update
-- cron. Powers the portfolio-value-over-time chart and day-over-day %
-- change badge. Starts accumulating from whenever this migration ships —
-- no retroactive backfill, since we don't have reliable historical price
-- depth for most tokens to reconstruct past days honestly.
CREATE TABLE IF NOT EXISTS account_portfolio_snapshots (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  snapshot_date TEXT NOT NULL,
  total_value_usd REAL NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (account_id, snapshot_date)
);

CREATE INDEX IF NOT EXISTS idx_account_portfolio_snapshots_account_date
  ON account_portfolio_snapshots (account_id, snapshot_date DESC);
