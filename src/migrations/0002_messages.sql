CREATE TABLE conversations (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('direct', 'group', 'channel')),
  encrypted INTEGER NOT NULL DEFAULT 1 CHECK (encrypted IN (0, 1)),
  direct_key TEXT UNIQUE,
  last_seq INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE members (
  conversation_id TEXT NOT NULL REFERENCES conversations (id),
  user_id TEXT NOT NULL REFERENCES users (id),
  read_seq INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (conversation_id, user_id)
) WITHOUT ROWID;

CREATE INDEX members_user ON members (user_id);

CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations (id),
  seq INTEGER NOT NULL,
  change_seq INTEGER NOT NULL,
  sender_id TEXT NOT NULL REFERENCES users (id),
  encrypted INTEGER NOT NULL CHECK (encrypted IN (0, 1)),
  body TEXT,
  sent_at INTEGER NOT NULL,
  deleted_at INTEGER,
  UNIQUE (conversation_id, seq),
  UNIQUE (conversation_id, change_seq),
  CHECK ((body IS NULL) = (deleted_at IS NOT NULL))
);
