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
