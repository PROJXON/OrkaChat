ALTER TABLE members ADD COLUMN moderator INTEGER NOT NULL DEFAULT 0 CHECK (moderator IN (0, 1));

ALTER TABLE conversations ADD COLUMN posting TEXT NOT NULL DEFAULT 'everyone' CHECK (posting IN ('everyone', 'moderators'));

CREATE TABLE channel_limits (
  conversation_id TEXT NOT NULL REFERENCES conversations (id),
  user_id TEXT NOT NULL REFERENCES users (id),
  banned INTEGER NOT NULL DEFAULT 0 CHECK (banned IN (0, 1)),
  muted_until INTEGER,
  PRIMARY KEY (conversation_id, user_id)
) WITHOUT ROWID;
