-- Prevent duplicate lots when cursor resets cause re-indexing of already-processed ranges.
-- The combination of wallet + chain + token + tx_hash + log_index uniquely identifies
-- a single token transfer event, so it can only ever produce one lot.
CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_token_lots_transfer_unique
  ON wallet_token_lots (wallet_address, chain_id, token_address, acquisition_tx_hash, acquisition_log_index);
