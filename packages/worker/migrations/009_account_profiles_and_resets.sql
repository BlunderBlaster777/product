ALTER TABLE accounts ADD COLUMN display_name TEXT;

ALTER TABLE accounts ADD COLUMN bio TEXT;

ALTER TABLE accounts ADD COLUMN timezone TEXT;

ALTER TABLE accounts ADD COLUMN website_url TEXT;

ALTER TABLE accounts ADD COLUMN email_verified_at INTEGER;

UPDATE accounts
SET display_name = COALESCE(display_name, username)
WHERE display_name IS NULL
  AND username IS NOT NULL;

CREATE TABLE IF NOT EXISTS account_password_reset_tokens (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  created_at INTEGER DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_account_password_reset_tokens_account_id
  ON account_password_reset_tokens (account_id, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_account_password_reset_tokens_active
  ON account_password_reset_tokens (token_hash, used_at, expires_at DESC);