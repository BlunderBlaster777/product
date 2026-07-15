-- Registry of every token we track prices for. `canonical_symbol` groups
-- wrapped/bridged representations under the asset they actually track (e.g.
-- cbBTC and cbETH are Base-native wrapped versions of BTC/ETH) so portfolio
-- exposure can be computed across wrapped + native forms of the same asset.
-- `source` + `source_ref` tell the price updater where to fetch from:
--   binance       -> source_ref is a Binance trading pair (e.g. BTCUSDT)
--   geckoterminal -> source_ref is a Base network pool address
CREATE TABLE IF NOT EXISTS tokens (
  symbol TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  canonical_symbol TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('binance', 'geckoterminal')),
  source_ref TEXT NOT NULL
);

INSERT OR IGNORE INTO tokens (symbol, name, canonical_symbol, source, source_ref) VALUES
  ('btc',   'Bitcoin',               'btc',   'binance',       'BTCUSDT'),
  ('eth',   'Ethereum',              'eth',   'binance',       'ETHUSDT'),
  ('sol',   'Solana',                'sol',   'binance',       'SOLUSDT'),
  ('aero',  'Aerodrome Finance',     'aero',  'geckoterminal', '0x6cdcb1c4a4d1c3c6d054b27ac5b77e89eafb971d'),
  ('degen', 'Degen',                 'degen', 'geckoterminal', '0xc9034c3e7f58003e6ae0c8438e7c8f4598d5acaa'),
  ('brett', 'Brett',                 'brett', 'geckoterminal', '0x4e829f8a5213c42535ab84aa40bd4adcce9cba02'),
  ('toshi', 'Toshi',                 'toshi', 'geckoterminal', '0x4b0aaf3ebb163dd45f663b38b6d93f6093ebc2d3'),
  ('cbbtc', 'Coinbase Wrapped BTC',  'btc',   'geckoterminal', '0x4e962bb3889bf030368f56810a9c96b83cb3e778'),
  ('cbeth', 'Coinbase Wrapped ETH',  'eth',   'geckoterminal', '0xb1383dc47d9971fc999c3a9088f79e744b376e97');
