ALTER TABLE users ADD COLUMN status_hidden INTEGER NOT NULL DEFAULT 0 CHECK (status_hidden IN (0, 1));
