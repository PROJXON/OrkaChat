CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  public_key TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);

CREATE INDEX devices_user ON devices (user_id);

CREATE TABLE key_packages (
  id INTEGER PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES devices (id),
  data TEXT NOT NULL,
  last_resort INTEGER NOT NULL CHECK (last_resort IN (0, 1)),
  expires_at INTEGER NOT NULL
);

CREATE INDEX key_packages_device ON key_packages (device_id, last_resort, expires_at);

ALTER TABLE conversations ADD COLUMN epoch INTEGER NOT NULL DEFAULT 0;
ALTER TABLE conversations ADD COLUMN group_info TEXT;

CREATE TABLE commits (
  conversation_id TEXT NOT NULL REFERENCES conversations (id),
  epoch INTEGER NOT NULL,
  device_id TEXT NOT NULL REFERENCES devices (id),
  data TEXT NOT NULL,
  welcome TEXT,
  added TEXT NOT NULL,
  PRIMARY KEY (conversation_id, epoch)
);

CREATE TABLE conversation_devices (
  conversation_id TEXT NOT NULL REFERENCES conversations (id),
  device_id TEXT NOT NULL REFERENCES devices (id),
  PRIMARY KEY (conversation_id, device_id)
) WITHOUT ROWID;

ALTER TABLE messages ADD COLUMN sender_device_id TEXT REFERENCES devices (id);
ALTER TABLE messages ADD COLUMN epoch INTEGER;
