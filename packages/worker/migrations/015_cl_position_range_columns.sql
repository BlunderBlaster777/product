-- Adds tick-range context to LP position snapshots for CL positions.
--   is_in_range       — 1 if currentTick is within [tickLower, tickUpper), else 0; NULL for V2 LP tokens.
--   price_lower_token0_usd — USD price of token0 at the lower tick boundary; NULL for V2.
--   price_upper_token0_usd — USD price of token0 at the upper tick boundary; NULL for V2.
ALTER TABLE wallet_liquidity_position_snapshots ADD COLUMN is_in_range INTEGER;
ALTER TABLE wallet_liquidity_position_snapshots ADD COLUMN price_lower_token0_usd REAL;
ALTER TABLE wallet_liquidity_position_snapshots ADD COLUMN price_upper_token0_usd REAL;
