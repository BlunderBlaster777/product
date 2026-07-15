-- Daily historical prices for BTC/ETH/SOL, sourced from Binance daily klines
-- (free, no key, full history) since CoinGecko's free tier now caps
-- historical lookups to the past 365 days.
CREATE TABLE IF NOT EXISTS token_prices (
  token_symbol TEXT NOT NULL,
  price_date TEXT NOT NULL,
  price_usd REAL NOT NULL,
  PRIMARY KEY (token_symbol, price_date)
);

CREATE INDEX IF NOT EXISTS idx_token_prices_symbol_date
  ON token_prices (token_symbol, price_date DESC);
