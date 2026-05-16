-- Task Manager Database Schema
-- Run this file once to initialise your PostgreSQL database
-- psql -U postgres -d taskmanager -f schema.sql

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ── Users ──────────────────────────────────────────────────────────────────
CREATE TABLE users (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  username    TEXT NOT NULL UNIQUE,
  password    TEXT NOT NULL,          -- bcrypt hash
  role        TEXT NOT NULL CHECK (role IN ('md', 'admin', 'assignee')),
  role_title  TEXT,                   -- e.g. "Accountant" (for assignees)
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed default MD account (password: md123)
INSERT INTO users (name, username, password, role)
VALUES ('MD', 'md', '$2b$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'md');
-- Note: regenerate this hash in production using bcrypt.hashSync('your_password', 10)

-- ── Repeating Tasks ────────────────────────────────────────────────────────
CREATE TABLE tasks (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name         TEXT NOT NULL,
  assignee_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_by   UUID NOT NULL REFERENCES users(id),
  freq         TEXT NOT NULL CHECK (freq IN ('D','W','M','Q','HY','Y')),
  dow          INTEGER,               -- 0–6, for W tasks
  dom          INTEGER,               -- 1–28, for M/Q tasks
  qm           INTEGER[],             -- quarter months array, for Q tasks
  dates        JSONB,                 -- [{m,d},...] for HY/Y tasks
  category     TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── One-off Tasks ──────────────────────────────────────────────────────────
CREATE TABLE oneoff_tasks (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL,
  assignee_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_by    UUID NOT NULL REFERENCES users(id),
  category      TEXT,
  original_due  DATE NOT NULL,
  current_due   DATE NOT NULL,
  revisions     INTEGER NOT NULL DEFAULT 0,
  done_at       TIMESTAMPTZ,
  done_by       UUID REFERENCES users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE oneoff_revisions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  oneoff_task_id UUID NOT NULL REFERENCES oneoff_tasks(id) ON DELETE CASCADE,
  revised_by     UUID NOT NULL REFERENCES users(id),
  old_due        DATE NOT NULL,
  new_due        DATE NOT NULL,
  revised_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Repeating Task Completions ─────────────────────────────────────────────
CREATE TABLE task_completions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id      UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  due_date     DATE NOT NULL,         -- the specific occurrence date
  completed_by UUID NOT NULL REFERENCES users(id),
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(task_id, due_date)
);

-- ── Activity Log ───────────────────────────────────────────────────────────
CREATE TABLE activity_log (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id   UUID REFERENCES users(id) ON DELETE SET NULL,
  action     TEXT NOT NULL,
  entity     TEXT,                    -- 'task' | 'oneoff' | 'user'
  entity_id  UUID,
  detail     TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Indexes ────────────────────────────────────────────────────────────────
CREATE INDEX idx_tasks_assignee      ON tasks(assignee_id);
CREATE INDEX idx_oneoff_assignee     ON oneoff_tasks(assignee_id);
CREATE INDEX idx_oneoff_due          ON oneoff_tasks(current_due);
CREATE INDEX idx_completions_task    ON task_completions(task_id);
CREATE INDEX idx_completions_due     ON task_completions(due_date);
CREATE INDEX idx_activity_actor      ON activity_log(actor_id);
CREATE INDEX idx_activity_created    ON activity_log(created_at DESC);

-- ── Updated_at trigger ────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
