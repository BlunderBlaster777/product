-- Add chain_id to the tokens table in PRICE_DB so the price registry can
-- distinguish tokens across chains. Existing rows are all on Base (8453).
ALTER TABLE tokens ADD COLUMN chain_id INTEGER NOT NULL DEFAULT 8453;

-- Drop the single-column unique index on base_address — the same address can
-- legitimately appear on multiple chains (e.g. USDC is deployed to the same
-- address on Base and Optimism). The composite (chain_id, base_address) is
-- what must be unique.
DROP INDEX IF EXISTS idx_tokens_base_address;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tokens_chain_base_address
  ON tokens (chain_id, base_address)
  WHERE base_address IS NOT NULL;
