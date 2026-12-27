ALTER TABLE conversations ADD COLUMN starts_encrypted INTEGER NOT NULL DEFAULT 1 CHECK (starts_encrypted IN (0, 1));
ALTER TABLE histories ADD COLUMN has_pin INTEGER NOT NULL DEFAULT 0 CHECK (has_pin IN (0, 1));
