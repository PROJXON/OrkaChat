CREATE TABLE chat_folders (
  conversation_id TEXT NOT NULL REFERENCES conversations (id),
  encrypted INTEGER NOT NULL CHECK (encrypted IN (0, 1)),
  drive_id TEXT NOT NULL,
  PRIMARY KEY (conversation_id, encrypted)
) WITHOUT ROWID;

CREATE TABLE files (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations (id),
  user_id TEXT NOT NULL REFERENCES users (id),
  drive_id TEXT NOT NULL,
  message_id TEXT REFERENCES messages (id),
  expires_at INTEGER,
  CHECK ((message_id IS NULL) = (expires_at IS NOT NULL))
);

CREATE INDEX files_message ON files (message_id);
CREATE INDEX files_expiry ON files (expires_at) WHERE expires_at IS NOT NULL;
