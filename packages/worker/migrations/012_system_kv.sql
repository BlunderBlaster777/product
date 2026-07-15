-- Simple key-value store for system-level flags (e.g. usage alerts).
CREATE TABLE IF NOT EXISTS system_kv (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
