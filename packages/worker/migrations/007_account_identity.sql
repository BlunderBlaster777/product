CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  email TEXT UNIQUE,
  username TEXT UNIQUE,
  password_hash TEXT,
  telegram_chat_id TEXT,
  primary_wallet_address TEXT UNIQUE,
  auth_mode TEXT NOT NULL DEFAULT 'hybrid'
    CHECK (auth_mode IN ('wallet_only', 'password', 'hybrid')),
  created_at INTEGER DEFAULT (unixepoch()),
  updated_at INTEGER DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS account_wallets (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  wallet_address TEXT NOT NULL UNIQUE,
  chain_id INTEGER NOT NULL DEFAULT 8453,
  label TEXT,
  is_primary INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_account_wallets_account_id
  ON account_wallets (account_id, created_at ASC);

CREATE TABLE IF NOT EXISTS account_sessions (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  last_used_at INTEGER,
  created_at INTEGER DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_account_sessions_account_id
  ON account_sessions (account_id, expires_at DESC);

ALTER TABLE users ADD COLUMN account_id TEXT;

ALTER TABLE monitored_wallets ADD COLUMN account_id TEXT;

ALTER TABLE user_subscriptions ADD COLUMN account_id TEXT;

ALTER TABLE subscription_payments ADD COLUMN account_id TEXT;

INSERT INTO accounts (
  email,
  username,
  password_hash,
  telegram_chat_id,
  primary_wallet_address,
  auth_mode,
  created_at,
  updated_at
)
SELECT
  u.email,
  u.username,
  u.password_hash,
  u.telegram_chat_id,
  u.wallet_address,
  CASE
    WHEN u.password_hash IS NOT NULL THEN 'hybrid'
    ELSE 'wallet_only'
  END,
  u.created_at,
  unixepoch()
FROM users u
WHERE NOT EXISTS (
  SELECT 1
  FROM accounts a
  WHERE a.primary_wallet_address = u.wallet_address
);

UPDATE users
SET account_id = (
  SELECT a.id
  FROM accounts a
  WHERE a.primary_wallet_address = users.wallet_address
)
WHERE account_id IS NULL;

INSERT OR IGNORE INTO account_wallets (
  account_id,
  wallet_address,
  chain_id,
  label,
  is_primary,
  created_at
)
SELECT
  u.account_id,
  u.wallet_address,
  8453,
  'Primary wallet',
  1,
  u.created_at
FROM users u
WHERE u.account_id IS NOT NULL;

UPDATE monitored_wallets
SET account_id = (
  SELECT u.account_id
  FROM users u
  WHERE u.wallet_address = monitored_wallets.user_wallet
)
WHERE account_id IS NULL;

UPDATE user_subscriptions
SET account_id = (
  SELECT u.account_id
  FROM users u
  WHERE u.wallet_address = user_subscriptions.user_wallet
)
WHERE account_id IS NULL;

UPDATE subscription_payments
SET account_id = (
  SELECT u.account_id
  FROM users u
  WHERE u.wallet_address = subscription_payments.user_wallet
)
WHERE account_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_monitored_wallets_account_id
  ON monitored_wallets (account_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_account_id
  ON user_subscriptions (account_id, current_period_end DESC);

CREATE INDEX IF NOT EXISTS idx_subscription_payments_account_id
  ON subscription_payments (account_id, paid_at DESC);