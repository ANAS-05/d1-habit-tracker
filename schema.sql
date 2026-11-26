-- Relational schema for the Habit & Streak Tracker (Cloudflare D1 / SQLite)
-- Apply remotely: npx wrangler d1 execute DB --remote --file=./schema.sql
-- Apply locally:  npx wrangler d1 execute DB --local --file=./schema.sql

-- 1. Parent table: holds each habit and its cached streak summary.
-- Keeping summary columns here makes reads (GET /habits/:id) O(1) for streak state,
-- while habit_logs below remains the source of truth for full history and recalculation.
CREATE TABLE IF NOT EXISTS habits (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  current_streak INTEGER NOT NULL DEFAULT 0 CHECK (current_streak >= 0),
  best_streak INTEGER NOT NULL DEFAULT 0 CHECK (best_streak >= 0),
  last_logged_date TEXT, -- Stored as ISO calendar date 'YYYY-MM-DD' (nullable until first log)
  created_at INTEGER NOT NULL -- Unix epoch milliseconds
);

-- 2. Child table: immutable log of completed calendar days per habit.
-- Two separate uniqueness constraints protect two different invariants:
--   a) idempotency_key UNIQUE: prevents a retried network request from creating a duplicate log.
--   b) UNIQUE(habit_id, log_date): prevents two *different* requests from logging the same day twice.
-- SQLite automatically builds B-tree indexes for both UNIQUE constraints, which also speeds up
-- `WHERE idempotency_key = ?` and `WHERE habit_id = ? ORDER BY log_date DESC/ASC`.
CREATE TABLE IF NOT EXISTS habit_logs (
  id TEXT PRIMARY KEY,
  habit_id TEXT NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
  log_date TEXT NOT NULL, -- Stored as 'YYYY-MM-DD'
  idempotency_key TEXT NOT NULL UNIQUE,
  note TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(habit_id, log_date)
);
