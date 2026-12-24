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



-- ===== v1.2: login, Premium, orders, question bank =====
-- Students (Google sign-in). Only what is needed: id = Google "sub", email, name, photo.
CREATE TABLE IF NOT EXISTS users (
  id         TEXT PRIMARY KEY,
  email      TEXT NOT NULL,
  name       TEXT DEFAULT '',
  picture    TEXT DEFAULT '',
  banned     INTEGER NOT NULL DEFAULT 0,
  created    INTEGER NOT NULL,
  last_login INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- Premium status. user_id is the Google sub, or "email:<address>" for a grant made before the person ever logged in.
CREATE TABLE IF NOT EXISTS entitlements (
  user_id    TEXT PRIMARY KEY,
  plan_id    TEXT DEFAULT '',
  flags      TEXT NOT NULL DEFAULT '[]',
  expires    INTEGER NOT NULL,
  source     TEXT DEFAULT '',         -- order:<id> | manual
  note       TEXT DEFAULT '',
  updated_at INTEGER NOT NULL
);

-- Manual-payment orders: pending -> approved | rejected | refunded. The same TrxID can be used only once per method.
CREATE TABLE IF NOT EXISTS orders (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL,
  email      TEXT DEFAULT '',
  plan_id    TEXT NOT NULL,
  plan       TEXT NOT NULL,           -- JSON snapshot of the plan when it was bought (name, duration, flags)
  list_price INTEGER NOT NULL,
  amount     INTEGER NOT NULL,        -- always computed on the server
  coupon     TEXT DEFAULT '',
  method     TEXT NOT NULL,
  sender     TEXT NOT NULL,
  trx_id     TEXT NOT NULL,
  note       TEXT DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'pending',
  reason     TEXT DEFAULT '',
  created    INTEGER NOT NULL,
  decided    INTEGER,
  decided_by TEXT DEFAULT '',
  UNIQUE(method, trx_id)
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, created);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, created);
CREATE INDEX IF NOT EXISTS idx_orders_sender ON orders(sender);
CREATE INDEX IF NOT EXISTS idx_orders_coupon ON orders(coupon, status);

CREATE TABLE IF NOT EXISTS coupons (
  code     TEXT PRIMARY KEY,
  kind     TEXT NOT NULL,             -- percent | fixed
  value    INTEGER NOT NULL,
  max_uses INTEGER NOT NULL DEFAULT 0, -- 0 = unlimited
  expires  INTEGER NOT NULL DEFAULT 0, -- 0 = never
  plans    TEXT NOT NULL DEFAULT '[]', -- [] = every plan
  active   INTEGER NOT NULL DEFAULT 1,
  created  INTEGER NOT NULL
);

-- Cloud-synced progress: ONE row per user.
CREATE TABLE IF NOT EXISTS progress (
  user_id    TEXT PRIMARY KEY,
  data       TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS devices (
  user_id   TEXT NOT NULL,
  device_id TEXT NOT NULL,
  label     TEXT DEFAULT '',
  last_seen INTEGER NOT NULL,
  PRIMARY KEY (user_id, device_id)
);

-- Question bank in chunks of 500 (one row per chunk, never one row per question).
--   kind 'q' = questions added by the admin (public) ; kind 'x' = explanations (served by the Worker, Premium-gated)
CREATE TABLE IF NOT EXISTS bank (
  subject    TEXT NOT NULL,
  kind       TEXT NOT NULL,
  idx        INTEGER NOT NULL,
  data       TEXT NOT NULL,           -- JSON object keyed by serial number
  meta       TEXT NOT NULL DEFAULT '{}', -- {n, free, reviewed}
  hash       TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (subject, kind, idx)
);

CREATE TABLE IF NOT EXISTS import_batches (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  subject TEXT NOT NULL,
  mode    TEXT NOT NULL,
  name    TEXT DEFAULT '',
  summary TEXT NOT NULL DEFAULT '{}',
  undo    TEXT NOT NULL DEFAULT '[]',
  created INTEGER NOT NULL,
  undone  INTEGER NOT NULL DEFAULT 0
);

-- small images (payment photos, QR codes, support photo): fetched by URL, cached for a year
CREATE TABLE IF NOT EXISTS assets (
  id      TEXT PRIMARY KEY,
  mime    TEXT NOT NULL,
  data    TEXT NOT NULL,              -- base64
  created INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  ts     INTEGER NOT NULL,
  actor  TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT DEFAULT '',
  detail TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_log(ts);

INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES('version','1',0);
