-- Migration 0003: Pearl Boutique & Customizable Leaderboard Pearl Avatars (Cloudflare D1 / SQLite)
-- Adds persistent Pearl Skin, Decoration Frame, Center Emblem, and Owned Cosmetics columns to users.
-- Applied idempotently via `wrangler d1 migrations apply pearl-loom-lb --local|--remote`.

ALTER TABLE users ADD COLUMN avatar_skin TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN avatar_frame TEXT NOT NULL DEFAULT 'frame-none';
ALTER TABLE users ADD COLUMN avatar_emblem TEXT NOT NULL DEFAULT 'emblem-initials';
ALTER TABLE users ADD COLUMN owned_cosmetics TEXT NOT NULL DEFAULT '[]';
