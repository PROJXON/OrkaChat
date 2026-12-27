CREATE TABLE switches (
  conversation_id TEXT NOT NULL REFERENCES conversations (id),
  number INTEGER NOT NULL,
  encrypted INTEGER NOT NULL CHECK (encrypted IN (0, 1)),
  seq INTEGER NOT NULL,
  at INTEGER NOT NULL,
  user_id TEXT NOT NULL REFERENCES users (id),
  device_id TEXT NOT NULL REFERENCES devices (id),
  payload TEXT NOT NULL,
  signature TEXT NOT NULL,
  ask TEXT,
  PRIMARY KEY (conversation_id, number)
);

CREATE TABLE switch_asks (
  conversation_id TEXT PRIMARY KEY REFERENCES conversations (id),
  user_id TEXT NOT NULL REFERENCES users (id),
  device_id TEXT NOT NULL REFERENCES devices (id),
  payload TEXT NOT NULL,
  signature TEXT NOT NULL
);
