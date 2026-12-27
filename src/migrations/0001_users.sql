CREATE TABLE users (
  id TEXT PRIMARY KEY,
  orkahr_id TEXT UNIQUE,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  photo_url TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
);
