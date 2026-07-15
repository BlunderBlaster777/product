-- Drop tables that were only used by poolPriceIndexer (now replaced by DexScreener).
-- pool_daily_state was never in a numbered migration — it was created manually.
-- known_pools and pool_derived_token_prices were created in 013_pool_price_index.sql.

DROP TABLE IF EXISTS pool_daily_state;
DROP TABLE IF EXISTS pool_derived_token_prices;
DROP TABLE IF EXISTS known_pools;
