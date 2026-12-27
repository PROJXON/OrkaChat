ALTER TABLE conversations ADD COLUMN name TEXT;
ALTER TABLE conversations ADD COLUMN owner_id TEXT REFERENCES users (id);
ALTER TABLE conversations ADD COLUMN members_add INTEGER NOT NULL DEFAULT 1 CHECK (members_add IN (0, 1));
ALTER TABLE conversations ADD COLUMN full_history INTEGER NOT NULL DEFAULT 0 CHECK (full_history IN (0, 1));

ALTER TABLE members ADD COLUMN joined_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE members ADD COLUMN from_seq INTEGER NOT NULL DEFAULT 0;

CREATE TABLE former_members (
  conversation_id TEXT NOT NULL REFERENCES conversations (id),
  user_id TEXT NOT NULL REFERENCES users (id),
  PRIMARY KEY (conversation_id, user_id)
) WITHOUT ROWID;

CREATE TABLE epoch_links (
  conversation_id TEXT NOT NULL REFERENCES conversations (id),
  epoch INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (conversation_id, epoch)
);
