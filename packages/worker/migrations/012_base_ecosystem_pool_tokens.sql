-- Adds 67 new Base-ecosystem tokens discovered from a >$250K-liquidity pool
-- sweep (data via Manus AI's GeckoTerminal scrape, pools.json at repo root,
-- not committed), cross-checked against CoinGecko's curated base-ecosystem
-- market-cap category (same source as the original 003/discover_top_tokens.py
-- seed) to keep out wash-traded/spam tokens that pure liquidity-threshold
-- discovery pulls in -- see README's "despxa"/"agent_001" note for why this
-- filter exists. 25 candidates that didn't appear in CoinGecko's curated list
-- were dropped, not inserted.
--
-- source_ref holds a pool contract address where the scrape provided a valid
-- one (purely a discovery-provenance field, mirroring the convention in
-- discover_top_tokens.py); it is NOT read by the live price-fetch path, which
-- uses base_address exclusively (see priceUpdater.ts). Most rows fall back to
-- base_address for source_ref since the scrape's pool addresses were largely
-- unavailable ('N/A') or malformed.

INSERT OR IGNORE INTO tokens (symbol, name, canonical_symbol, source, source_ref, base_address) VALUES
  ('msusd', 'Metronome Synth USD', 'msusd', 'geckoterminal', '0x526728dbc96689597f85ae4cd716d4f7fccbae9d', '0x526728dbc96689597f85ae4cd716d4f7fccbae9d'),
  ('despxa', 'DeFi S&P 500', 'despxa', 'geckoterminal', '0x9c5c365e764829876243d0b289733b9d2b729685', '0x9c5c365e764829876243d0b289733b9d2b729685'),
  ('bald', 'Bald', 'bald', 'geckoterminal', '0x27d2decb4bfc9c76f0309b8e88dec3a601fe25a8', '0x27d2decb4bfc9c76f0309b8e88dec3a601fe25a8'),
  ('dino', 'Coding Dino', 'dino', 'geckoterminal', '0x85e90a5430af45776548adb82ee4cd9e33b08077', '0x85e90a5430af45776548adb82ee4cd9e33b08077'),
  ('fai', 'Freysa AI', 'fai', 'geckoterminal', '0xb33ff54b9f7242ef1593d2c9bcd8f9df46c77935', '0xb33ff54b9f7242ef1593d2c9bcd8f9df46c77935'),
  ('bored', 'BORED', 'bored', 'geckoterminal', '0x70737489dfdf1a29b7584d40500d3561bd4fe196', '0x70737489dfdf1a29b7584d40500d3561bd4fe196'),
  ('rei', 'Rei', 'rei', 'geckoterminal', '0x6b2504a03ca4d43d0d73776f6ad46dab2f2a4cfd', '0x6b2504a03ca4d43d0d73776f6ad46dab2f2a4cfd'),
  ('usdt', 'L2 Standard Bridged USDT (Base)', 'usdt', 'geckoterminal', '0xfde4c96c8593536e31f229ea8f37b2ada2699bb2', '0xfde4c96c8593536e31f229ea8f37b2ada2699bb2'),
  ('fbomb', 'Fantom Bomb', 'fbomb', 'geckoterminal', '0x74ccbe53f77b08632ce0cb91d3a545bf6b8e0979', '0x74ccbe53f77b08632ce0cb91d3a545bf6b8e0979'),
  ('clanker', 'tokenbot', 'clanker', 'geckoterminal', '0x1bc0c42215582d5a085795f4badbac3ff36d1bcb', '0x1bc0c42215582d5a085795f4badbac3ff36d1bcb'),
  ('send', 'Send', 'send', 'geckoterminal', '0xeab49138ba2ea6dd776220fe26b7b8e446638956', '0xeab49138ba2ea6dd776220fe26b7b8e446638956'),
  ('well', 'Moonwell', 'well', 'geckoterminal', '0xa88594d404727625a9437c3f886c7643872296ae', '0xa88594d404727625a9437c3f886c7643872296ae'),
  ('usdz', 'Anzen USDz', 'usdz', 'geckoterminal', '0x04d5ddf5f3a8939889f11e97f8c4bb48317f1938', '0x04d5ddf5f3a8939889f11e97f8c4bb48317f1938'),
  ('susdz', 'Anzen Staked USDz', 'usdz', 'geckoterminal', '0xe31ee12bdfdd0573d634124611e85338e2cbf0cf', '0xe31ee12bdfdd0573d634124611e85338e2cbf0cf'),
  ('cbmega', 'Coinbase Wrapped MEGA', 'cbmega', 'geckoterminal', '0xcb111e6a2a3bde90856d299d61341ac302167d23', '0xcb111e6a2a3bde90856d299d61341ac302167d23'),
  ('ussi', 'USSI', 'ussi', 'geckoterminal', '0x3a46ed8fceb6ef1ada2e4600a522ae7e24d2ed18', '0x3a46ed8fceb6ef1ada2e4600a522ae7e24d2ed18'),
  ('panana', 'Panana', 'panana', 'geckoterminal', '0x844c03892863b0e3e00e805e41b34527044d5c72', '0x844c03892863b0e3e00e805e41b34527044d5c72'),
  ('tig', 'The Innovation Game', 'tig', 'geckoterminal', '0x0c03ce270b4826ec62e7dd007f0b716068639f7b', '0x0c03ce270b4826ec62e7dd007f0b716068639f7b'),
  ('doginme', 'doginme', 'doginme', 'geckoterminal', '0x6921b130d297cc43754afba22e5eac0fbf8db75b', '0x6921b130d297cc43754afba22e5eac0fbf8db75b'),
  ('sapien', 'Sapien', 'sapien', 'geckoterminal', '0xc729777d0470f30612b1564fd96e8dd26f5814e3', '0xc729777d0470f30612b1564fd96e8dd26f5814e3'),
  ('deus', 'XMAQUINA', 'deus', 'geckoterminal', '0x940a319b75861014a220d9c6c144d108552b089b', '0x940a319b75861014a220d9c6c144d108552b089b'),
  ('uxrp', 'Wrapped XRP (Universal)', 'uxrp', 'geckoterminal', '0x2615a94df961278dcbc41fb0a54fec5f10a693ae', '0x2615a94df961278dcbc41fb0a54fec5f10a693ae'),
  ('pros', 'Wrapped PROS', 'pros', 'geckoterminal', '0x8a8e4170c09074b109352190d47e54d7c1f61e4e', '0x8b7dde054be9d180c1be7fae0874697374a49832'),
  ('ghst', 'Aavegotchi', 'ghst', 'geckoterminal', '0xcd2f22236dd9dfe2356d7c543161d4d260fd9bcb', '0xcd2f22236dd9dfe2356d7c543161d4d260fd9bcb'),
  ('lmts', 'Limitless', 'lmts', 'geckoterminal', '0x9eadbe35f3ee3bf3e28180070c429298a1b02f93', '0x9eadbe35f3ee3bf3e28180070c429298a1b02f93'),
  ('edel', 'Edel', 'edel', 'geckoterminal', '0xfb31f85a8367210b2e4ed2360d2da9dc2d2ccc95', '0xfb31f85a8367210b2e4ed2360d2da9dc2d2ccc95'),
  ('up', 'Superform', 'up', 'geckoterminal', '0x5b2193fdc451c1f847be09ca9d13a4bf60f8c86b', '0x5b2193fdc451c1f847be09ca9d13a4bf60f8c86b'),
  ('r1', 'Ratio1', 'r1', 'geckoterminal', '0x6444c6c2d527d85ea97032da9a7504d6d1448ecf', '0x6444c6c2d527d85ea97032da9a7504d6d1448ecf'),
  ('zuzalu', 'zuzalu', 'zuzalu', 'geckoterminal', '0x3054e8f8fba3055a42e5f5228a2a4e2ab1326933', '0x3054e8f8fba3055a42e5f5228a2a4e2ab1326933'),
  ('ski', 'Ski Mask Dog', 'ski', 'geckoterminal', '0x768be13e1680b5ebe0024c42c896e3db59ec0149', '0x768be13e1680b5ebe0024c42c896e3db59ec0149'),
  ('bsdeth', 'Based ETH', 'eth', 'geckoterminal', '0xcb327b99ff831bf8223cced12b1338ff3aa322ff', '0xcb327b99ff831bf8223cced12b1338ff3aa322ff'),
  ('ctr', 'Citrea', 'ctr', 'geckoterminal', '0x0ab02e160f0df68dc049b012c514857306960eae', '0x11030f79109269d796fd0fb956d6244e502757f7'),
  ('cmc20', 'CoinMarketCap 20 Index DTF', 'cmc20', 'geckoterminal', '0xa0a8481fc246cd12f75227abb96220ff5360fad3', '0xa0a8481fc246cd12f75227abb96220ff5360fad3'),
  ('keycat', 'Keyboard Cat (Base)', 'keycat', 'geckoterminal', '0x9a26f5433671751c3276a065f57e5a02d2817973', '0x9a26f5433671751c3276a065f57e5a02d2817973'),
  ('drb', 'DebtReliefBot', 'drb', 'geckoterminal', '0x3ec2156d4c0a9cbdab4a016633b7bcf6a8d68ea2', '0x3ec2156d4c0a9cbdab4a016633b7bcf6a8d68ea2'),
  ('usdbc', 'Bridged USDC (Base)', 'usdc', 'geckoterminal', '0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca', '0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca'),
  ('defi.ssi', 'DEFI.ssi', 'defi.ssi', 'geckoterminal', '0x164ffdae2fe3891714bc2968f1875ca4fa1079d0', '0x164ffdae2fe3891714bc2968f1875ca4fa1079d0'),
  ('xsgd', 'XSGD', 'xsgd', 'geckoterminal', '0x0a4c9cb2778ab3302996a34befcf9a8bc288c33b', '0x0a4c9cb2778ab3302996a34befcf9a8bc288c33b'),
  ('veil', 'Veil Token', 'veil', 'geckoterminal', '0x767a739d1a152639e9ea1d8c1bd55fdc5b217d7f', '0x767a739d1a152639e9ea1d8c1bd55fdc5b217d7f'),
  ('edge', 'Definitive', 'edge', 'geckoterminal', '0xed6e000def95780fb89734c07ee2ce9f6dcaf110', '0xed6e000def95780fb89734c07ee2ce9f6dcaf110'),
  ('b3', 'B3 (Base)', 'b3', 'geckoterminal', '0xb3b32f9f8827d4634fe7d973fa1034ec9fddb3b3', '0xb3b32f9f8827d4634fe7d973fa1034ec9fddb3b3'),
  ('recall', 'Recall', 'recall', 'geckoterminal', '0x1f16e03c1a5908818f47f6ee7bb16690b40d0671', '0x1f16e03c1a5908818f47f6ee7bb16690b40d0671'),
  ('play', 'PlaysOut', 'play', 'geckoterminal', '0xf1cacd7e005b9337c58aae77bc88d93c635cdf4d', '0x853a7c99227499dba9db8c3a02aa691afdebf841'),
  ('charred', 'Charred Treasures', 'charred', 'geckoterminal', '0x11ff37785b849f38117a7ab2dff766c056d8ba6d', '0x11ff37785b849f38117a7ab2dff766c056d8ba6d'),
  ('tree', 'Tree', 'tree', 'geckoterminal', '0x52c2b317eb0bb61e650683d2f287f56c413e4cf6', '0x52c2b317eb0bb61e650683d2f287f56c413e4cf6'),
  ('meme.ssi', 'MEME.ssi', 'meme.ssi', 'geckoterminal', '0xdd3acdbdc7b358df453a6cb6bca56c92aa5743aa', '0xdd3acdbdc7b358df453a6cb6bca56c92aa5743aa'),
  ('dejaaa', 'DeFi Janus Henderson Anemoy AAA CLO Fund', 'dejaaa', 'geckoterminal', '0xaaa0008c8cf3a7dca931adaf04336a5d808c82cc', '0xaaa0008c8cf3a7dca931adaf04336a5d808c82cc'),
  ('eusd', 'Electronic USD', 'eusd', 'geckoterminal', '0xcfa3ef56d303ae4faaba0592388f19d7c3399fb4', '0xcfa3ef56d303ae4faaba0592388f19d7c3399fb4'),
  ('lcap', 'CF Large Cap Index', 'lcap', 'geckoterminal', '0x4da9a0f397db1397902070f93a4d6ddbc0e0e6e8', '0x4da9a0f397db1397902070f93a4d6ddbc0e0e6e8'),
  ('mamo', 'Mamo', 'mamo', 'geckoterminal', '0x7300b37dfdfab110d83290a29dfb31b1740219fe', '0x7300b37dfdfab110d83290a29dfb31b1740219fe'),
  ('usol', 'Wrapped Solana (Universal)', 'sol', 'geckoterminal', '0x9b8df6e244526ab5f6e6400d331db28c8fdddb55', '0x9b8df6e244526ab5f6e6400d331db28c8fdddb55'),
  ('alb', 'Alien Base', 'alb', 'geckoterminal', '0x1dd2d631c92b1acdfcdd51a0f7145a50130050c4', '0x1dd2d631c92b1acdfcdd51a0f7145a50130050c4'),
  ('elsa', 'Elsa', 'elsa', 'geckoterminal', '0x29cc30f9d113b356ce408667aa6433589cecbdca', '0x29cc30f9d113b356ce408667aa6433589cecbdca'),
  ('moew', 'MOEW', 'moew', 'geckoterminal', '0x15ac90165f8b45a80534228bdcb124a011f62fee', '0x15ac90165f8b45a80534228bdcb124a011f62fee'),
  ('simmi', 'Simmi Token', 'simmi', 'geckoterminal', '0x161e113b8e9bbaefb846f73f31624f6f9607bd44', '0x161e113b8e9bbaefb846f73f31624f6f9607bd44'),
  ('ofc', 'OneFootball Credits', 'ofc', 'geckoterminal', '0x752c5a95d202972e124390f30a50154409d3c858', '0x752c5a95d202972e124390f30a50154409d3c858'),
  ('frok', 'FROK', 'frok', 'geckoterminal', '0x42069babe14fb1802c5cb0f50bb9d2ad6fef55e2', '0x42069babe14fb1802c5cb0f50bb9d2ad6fef55e2'),
  ('npc', 'Non-Playable Coin', 'npc', 'geckoterminal', '0xb166e8b140d35d9d8226e40c09f757bac5a4d87d', '0xb166e8b140d35d9d8226e40c09f757bac5a4d87d'),
  ('miggles', 'Mr. Miggles', 'miggles', 'geckoterminal', '0xb1a03eda10342529bbf8eb700a06c60441fef25d', '0xb1a03eda10342529bbf8eb700a06c60441fef25d'),
  ('true', 'True', 'true', 'geckoterminal', '0x21cfcfc3d8f98fc728f48341d10ad8283f6eb7ab', '0x21cfcfc3d8f98fc728f48341d10ad8283f6eb7ab'),
  ('benji', 'Basenji', 'benji', 'geckoterminal', '0xbc45647ea894030a4e9801ec03479739fa2485f0', '0xbc45647ea894030a4e9801ec03479739fa2485f0'),
  ('usd+', 'Overnight.fi USD+ (Base)', 'usd+', 'geckoterminal', '0xb79dd08ea68a908a97220c76d19a6aa9cbde4376', '0xb79dd08ea68a908a97220c76d19a6aa9cbde4376'),
  ('musd', 'Mezo USD', 'musd', 'geckoterminal', '0xdd468a1ddc392dcdbef6db6e34e89aa338f9f186', '0xdd468a1ddc392dcdbef6db6e34e89aa338f9f186'),
  ('ads', 'Adshares', 'ads', 'geckoterminal', '0xb20a4bd059f5914a2f8b9c18881c637f79efb7df', '0xb20a4bd059f5914a2f8b9c18881c637f79efb7df'),
  ('bid', 'CreatorBid', 'bid', 'geckoterminal', '0xa1832f7f4e534ae557f9b5ab76de54b1873e498b', '0xa1832f7f4e534ae557f9b5ab76de54b1873e498b'),
  ('trust', 'Intuition', 'trust', 'geckoterminal', '0x6cd905df2ed214b22e0d48ff17cd4200c1c6d8a3', '0x6cd905df2ed214b22e0d48ff17cd4200c1c6d8a3'),
  ('auki', 'Auki', 'auki', 'geckoterminal', '0xf9569cfb8fd265e91aa478d86ae8c78b8af55df4', '0xf9569cfb8fd265e91aa478d86ae8c78b8af55df4');
