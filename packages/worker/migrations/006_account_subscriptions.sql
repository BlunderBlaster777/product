ALTER TABLE users ADD COLUMN username TEXT;

ALTER TABLE users ADD COLUMN password_hash TEXT;

CREATE TABLE IF NOT EXISTS subscription_plans (
  code TEXT PRIMARY KEY CHECK (code IN ('free', 'pro', 'max')),
  name TEXT NOT NULL,
  price_usdc REAL NOT NULL,
  billing_period_days INTEGER NOT NULL DEFAULT 30,
  wallet_limit INTEGER NOT NULL,
  history_days INTEGER NOT NULL,
  sync_interval_minutes INTEGER NOT NULL,
  alerts_enabled INTEGER NOT NULL DEFAULT 0,
  full_pnl_enabled INTEGER NOT NULL DEFAULT 0,
  exports_enabled INTEGER NOT NULL DEFAULT 0,
  advanced_analytics_enabled INTEGER NOT NULL DEFAULT 0,
  feature_flags_json TEXT,
  created_at INTEGER DEFAULT (unixepoch())
);

INSERT OR REPLACE INTO subscription_plans (
  code,
  name,
  price_usdc,
  billing_period_days,
  wallet_limit,
  history_days,
  sync_interval_minutes,
  alerts_enabled,
  full_pnl_enabled,
  exports_enabled,
  advanced_analytics_enabled,
  feature_flags_json
) VALUES
  (
    'free',
    'Free',
    0,
    30,
    1,
    30,
    1440,
    0,
    0,
    0,
    0,
    '{"holdings":true,"portfolio_value":true,"limited_pnl":true}'
  ),
  (
    'pro',
    'Pro',
    15,
    30,
    5,
    3650,
    60,
    1,
    1,
    1,
    0,
    '{"holdings":true,"portfolio_value":true,"full_pnl":true,"exports":true,"alerts":true}'
  ),
  (
    'max',
    'Max',
    45,
    30,
    20,
    3650,
    15,
    1,
    1,
    1,
    1,
    '{"holdings":true,"portfolio_value":true,"full_pnl":true,"exports":true,"alerts":true,"advanced_analytics":true}'
  );

CREATE TABLE IF NOT EXISTS user_subscriptions (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_wallet TEXT NOT NULL REFERENCES users(wallet_address) ON DELETE CASCADE,
  plan_code TEXT NOT NULL REFERENCES subscription_plans(code),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'grace', 'expired', 'canceled')),
  started_at INTEGER,
  current_period_start INTEGER,
  current_period_end INTEGER,
  renewal_due_at INTEGER,
  payment_source TEXT NOT NULL DEFAULT 'admin'
    CHECK (payment_source IN ('admin', 'manual', 'onchain_usdc')),
  last_payment_tx_hash TEXT,
  created_at INTEGER DEFAULT (unixepoch()),
  updated_at INTEGER DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_wallet_period
  ON user_subscriptions (user_wallet, current_period_end DESC);

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_status
  ON user_subscriptions (status, plan_code);

CREATE TABLE IF NOT EXISTS subscription_payments (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_subscription_id TEXT REFERENCES user_subscriptions(id) ON DELETE CASCADE,
  user_wallet TEXT NOT NULL REFERENCES users(wallet_address) ON DELETE CASCADE,
  chain_id INTEGER NOT NULL DEFAULT 8453,
  plan_code TEXT NOT NULL REFERENCES subscription_plans(code),
  amount_usdc REAL NOT NULL,
  tx_hash TEXT UNIQUE,
  paid_at INTEGER,
  status TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('pending', 'confirmed', 'failed', 'refunded')),
  raw_event_json TEXT,
  created_at INTEGER DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_subscription_payments_wallet_paid_at
  ON subscription_payments (user_wallet, paid_at DESC);

INSERT INTO user_subscriptions (
  id,
  user_wallet,
  plan_code,
  status,
  started_at,
  current_period_start,
  current_period_end,
  renewal_due_at,
  payment_source,
  created_at,
  updated_at
)
SELECT
  lower(hex(randomblob(16))),
  wallet_address,
  CASE WHEN tier = 'whale' THEN 'max' ELSE tier END,
  CASE
    WHEN subscription_expiry IS NULL OR subscription_expiry >= unixepoch() THEN 'active'
    ELSE 'expired'
  END,
  created_at,
  created_at,
  subscription_expiry,
  subscription_expiry,
  'admin',
  unixepoch(),
  unixepoch()
FROM users
WHERE tier IN ('pro', 'whale')
  AND NOT EXISTS (
    SELECT 1
    FROM user_subscriptions us
    WHERE us.user_wallet = users.wallet_address
  );