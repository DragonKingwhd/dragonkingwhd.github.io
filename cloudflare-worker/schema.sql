CREATE TABLE IF NOT EXISTS chat_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip TEXT,
  country TEXT,
  page_url TEXT,
  page_title TEXT,
  question TEXT,
  answer TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_logs_ip_created_at
  ON chat_logs (ip, created_at);

CREATE INDEX IF NOT EXISTS idx_chat_logs_created_at_desc
  ON chat_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS visit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip TEXT NOT NULL,
  country TEXT DEFAULT '',
  city TEXT DEFAULT '',
  lat REAL,
  lng REAL,
  page_url TEXT DEFAULT '',
  page_title TEXT DEFAULT '',
  notified INTEGER DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_visit_logs_ip_time
  ON visit_logs (ip, created_at);

