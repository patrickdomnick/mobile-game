-- Migration 0005: Client & Worker error telemetry (deduplicated by fingerprint, synced daily to GitHub Issues)
-- One row per distinct error. Repeats only bump `count` / `last_seen`, so a crash loop costs one row, not thousands.
CREATE TABLE IF NOT EXISTS client_errors (
  fingerprint TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  stack TEXT NOT NULL DEFAULT '',
  first_version TEXT NOT NULL DEFAULT '',
  last_version TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  screen TEXT NOT NULL DEFAULT '',
  count INTEGER NOT NULL DEFAULT 1,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  github_issue_number INTEGER,
  github_issue_url TEXT,
  reported_count INTEGER NOT NULL DEFAULT 0,
  synced_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_client_errors_status ON client_errors (status, last_seen DESC);
CREATE INDEX IF NOT EXISTS idx_client_errors_first_seen ON client_errors (first_seen DESC);
