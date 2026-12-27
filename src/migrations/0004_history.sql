ALTER TABLE devices ADD COLUMN admitted_at INTEGER;
ALTER TABLE devices ADD COLUMN verify_asked_at INTEGER;
ALTER TABLE devices ADD COLUMN verified_at INTEGER;
ALTER TABLE devices ADD COLUMN code_check TEXT;
ALTER TABLE devices ADD COLUMN grant_data TEXT;

UPDATE devices SET admitted_at = created_at;

CREATE UNIQUE INDEX devices_verified ON devices (user_id, verified_at);

CREATE TABLE histories (
  user_id TEXT PRIMARY KEY REFERENCES users (id),
  id TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);

CREATE TABLE history_keys (
  history_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL REFERENCES conversations (id),
  epoch INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (history_id, conversation_id, epoch)
);
