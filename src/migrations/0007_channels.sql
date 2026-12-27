CREATE TABLE traits (
  user_id TEXT NOT NULL REFERENCES users (id),
  kind TEXT NOT NULL CHECK (kind IN ('app', 'department', 'role')),
  value TEXT NOT NULL,
  PRIMARY KEY (user_id, kind, value)
) WITHOUT ROWID;

CREATE TABLE channel_rules (
  conversation_id TEXT NOT NULL REFERENCES conversations (id),
  kind TEXT NOT NULL CHECK (kind IN ('app', 'department', 'role')),
  value TEXT NOT NULL,
  PRIMARY KEY (conversation_id, kind, value)
) WITHOUT ROWID;

ALTER TABLE conversations ADD COLUMN archived_at INTEGER;

ALTER TABLE conversation_devices ADD COLUMN removed INTEGER NOT NULL DEFAULT 0 CHECK (removed IN (0, 1));

CREATE TABLE admin_log (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  actor_id TEXT NOT NULL REFERENCES users (id),
  action TEXT NOT NULL,
  conversation_id TEXT REFERENCES conversations (id),
  details TEXT NOT NULL
);
