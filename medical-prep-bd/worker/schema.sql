-- Run once:  npx wrangler d1 execute mcq-db --remote --file=worker/schema.sql

CREATE TABLE IF NOT EXISTS overrides (
  id         TEXT PRIMARY KEY,        -- e.g. biology-112
  data       TEXT NOT NULL,           -- JSON: {q?, o?, a?, e? (explanation), hidden?, verified?, added?/k/n for admin-added questions}
  note       TEXT DEFAULT '',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS reports (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  qid        TEXT NOT NULL,
  reason     TEXT DEFAULT 'other',
  note       TEXT DEFAULT '',
  status     TEXT DEFAULT 'open',     -- open | resolved
  ip_hash    TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status, created_at);

-- rate limiting (reports, failed logins). Rows are tiny; the Worker deletes entries older than a day.
CREATE TABLE IF NOT EXISTS hits (
  kind TEXT NOT NULL,
  ip   TEXT NOT NULL,
  ts   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hits ON hits(kind, ip, ts);

-- anonymous daily counters (only when the admin switches them on)
CREATE TABLE IF NOT EXISTS events (
  day  TEXT NOT NULL,
  name TEXT NOT NULL,
  n    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, name)
);

INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES('version','1',0);
