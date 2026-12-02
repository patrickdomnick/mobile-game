-- Migration 0002: Player Feedback & Bug Reports (synced daily to GitHub Issues)
CREATE TABLE IF NOT EXISTS feedback_reports (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  client_hash TEXT NOT NULL,
  category TEXT NOT NULL,
  message TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  app_version TEXT NOT NULL DEFAULT '',
  screen TEXT NOT NULL DEFAULT '',
  level_key TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  diagnostics_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending',
  github_issue_number INTEGER,
  github_issue_url TEXT,
  created_at INTEGER NOT NULL,
  synced_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_feedback_status ON feedback_reports (status, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_feedback_client_time ON feedback_reports (client_hash, created_at DESC);
