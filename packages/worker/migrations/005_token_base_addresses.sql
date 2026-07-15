ALTER TABLE tokens ADD COLUMN base_address TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tokens_base_address
  ON tokens (base_address);