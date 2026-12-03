-- The coach's lasting memory (src/memory.ts) and the calendar changes it proposes (src/ops.ts).
-- Apply with `npm run db:migrate` (remote) or `npm run db:migrate:local`.

-- What lasts about Wout's situation: one row per fact, grouped by section.
-- A removed fact keeps its row (removed is set), so memory_log can show what it said.
CREATE TABLE facts (
  id INTEGER PRIMARY KEY,
  section TEXT NOT NULL,
  text TEXT NOT NULL,
  updated TEXT NOT NULL,        -- YYYY-MM-DD, Europe/Brussels
  removed TEXT                  -- YYYY-MM-DD when forgotten; NULL while it stands
);

-- Why the plan is what it is. Append-only: an outcome is a new row pointing at the decision it answers.
CREATE TABLE decisions (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL,           -- YYYY-MM-DD, set by the Worker
  decision TEXT NOT NULL,
  why TEXT NOT NULL,
  check_next TEXT,              -- what to look at next; NULL = record only
  outcome_of INTEGER REFERENCES decisions(id),
  verdict TEXT                  -- outcomes only: supported, not supported or unclear
);

-- FEEDBACK TREND flags (at most one per 7 days, the coach prompt checks).
CREATE TABLE flags (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL,
  text TEXT NOT NULL
);

-- Every change to facts, for an audit trail (what git history used to give).
CREATE TABLE memory_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,             -- ISO time
  action TEXT NOT NULL,         -- add, replace, remove
  fact_id INTEGER NOT NULL,
  before TEXT,
  after TEXT
);

-- Calendar changes the coach proposed with discord-post --confirm --ops; the Worker carries them out on ✅.
CREATE TABLE proposals (
  id TEXT PRIMARY KEY,
  created TEXT NOT NULL,        -- ISO time
  ops TEXT NOT NULL,            -- JSON, validated (src/ops.ts)
  expect TEXT NOT NULL,         -- JSON: the events the ops change, as they were when proposed
  decision TEXT,                -- JSON {decision, why, check}: logged when it's carried out
  status TEXT NOT NULL DEFAULT 'open', -- open, done, failed, cancelled
  result TEXT
);
