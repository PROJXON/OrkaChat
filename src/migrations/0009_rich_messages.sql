ALTER TABLE messages ADD COLUMN edited_at INTEGER;
ALTER TABLE messages ADD COLUMN details TEXT;

CREATE TABLE reactions (
  message_id TEXT NOT NULL REFERENCES messages (id),
  user_id TEXT NOT NULL REFERENCES users (id),
  device_id TEXT REFERENCES devices (id),
  epoch INTEGER,
  encrypted INTEGER NOT NULL CHECK (encrypted IN (0, 1)),
  body TEXT NOT NULL,
  seq INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id)
);
