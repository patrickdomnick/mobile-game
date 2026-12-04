-- Migration 0004: Pearl Loom v4.0.0 Breaking Scoring Reset (Cloudflare D1 / SQLite)
-- v4.0.0 replaced tray-based star ratings with deterministic score thresholds (40% / 60% of each board's
-- DirectPerfectScore) and raised the early Heart Pearl bonus to a decaying +2,000 -> +200. Every pre-v4.0.0
-- score, link code, device token and user (human + legacy AI) is invalidated by the new scoring model, so this
-- migration wipes them in one coordinated reset. feedback_reports is deliberately preserved.
-- Applied idempotently via `wrangler d1 migrations apply pearl-loom-lb --local|--remote`.

ALTER TABLE level_bounds ADD COLUMN star2_threshold INTEGER NOT NULL DEFAULT 0;
ALTER TABLE level_bounds ADD COLUMN star3_threshold INTEGER NOT NULL DEFAULT 0;

DELETE FROM scores;
DELETE FROM link_codes;
DELETE FROM device_tokens;
DELETE FROM users;
