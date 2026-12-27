ALTER TABLE users ADD COLUMN suspended_at INTEGER;

ALTER TABLE users ADD COLUMN warned_at INTEGER;

CREATE TABLE blocks (
  user_id TEXT NOT NULL REFERENCES users (id),
  blocked_id TEXT NOT NULL REFERENCES users (id),
  PRIMARY KEY (user_id, blocked_id)
) WITHOUT ROWID;

CREATE TABLE reports (
  id TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  reporter_id TEXT NOT NULL REFERENCES users (id),
  conversation_id TEXT REFERENCES conversations (id),
  kind TEXT NOT NULL CHECK (kind IN ('direct', 'group', 'channel')),
  name TEXT,
  note TEXT NOT NULL,
  messages TEXT NOT NULL
);

CREATE INDEX reports_conversation ON reports (conversation_id);

DROP VIEW folder_members;

CREATE VIEW folder_members AS
  SELECT f.conversation_id, u.id AS user_id, u.email
  FROM chat_folders f
  JOIN conversations c ON c.id = f.conversation_id AND c.encrypted = 0
  JOIN members m ON m.conversation_id = c.id
  JOIN users u ON u.id = m.user_id AND u.active = 1 AND u.suspended_at IS NULL
  WHERE f.encrypted = 0;
