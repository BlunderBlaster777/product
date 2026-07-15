ALTER TABLE accounts ADD COLUMN avatar_url TEXT;

ALTER TABLE asset_metadata ADD COLUMN logo_url TEXT;

CREATE INDEX IF NOT EXISTS idx_asset_metadata_logo_url
  ON asset_metadata (logo_url);