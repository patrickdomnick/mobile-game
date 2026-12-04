-- Pearl Loom v4.0 Cross-Platform Leaderboard Schema (Cloudflare D1 / SQLite)
-- Zero-maintenance single-file schema with SHA-256 hashed tokens, 15-min single-use sync codes,
-- physics-calibrated level bounds, and indexed monotonic personal-best scores.

CREATE TABLE IF NOT EXISTS users (
  user_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL DEFAULT 'You',
  avatar_color TEXT NOT NULL DEFAULT '#f5b82e',
  avatar_skin TEXT NOT NULL DEFAULT '',
  avatar_frame TEXT NOT NULL DEFAULT 'frame-none',
  avatar_emblem TEXT NOT NULL DEFAULT 'emblem-initials',
  owned_cosmetics TEXT NOT NULL DEFAULT '[]',
  last_submit_ms INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS device_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'web',
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_device_tokens_user ON device_tokens (user_id);

CREATE TABLE IF NOT EXISTS link_codes (
  code_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

-- star2_threshold / star3_threshold: v4.0.0 score-based 2-star / 3-star thresholds (0 = client derives them from its sim).
CREATE TABLE IF NOT EXISTS level_bounds (
  board_key TEXT PRIMARY KEY,
  pearls INTEGER NOT NULL,
  max_score INTEGER NOT NULL,
  star2_threshold INTEGER NOT NULL DEFAULT 0,
  star3_threshold INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS scores (
  board_key TEXT NOT NULL,
  user_id TEXT NOT NULL,
  score INTEGER NOT NULL,
  stars INTEGER NOT NULL,
  max_streak INTEGER NOT NULL,
  clean_pct INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (board_key, user_id),
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_scores_rank
  ON scores (board_key, score DESC, stars DESC, max_streak DESC, updated_at ASC);

CREATE INDEX IF NOT EXISTS idx_scores_user
  ON scores (user_id, board_key);
