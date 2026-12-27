ALTER TABLE users ADD COLUMN do_not_disturb INTEGER NOT NULL DEFAULT 0 CHECK (do_not_disturb IN (0, 1));
ALTER TABLE members ADD COLUMN alerts TEXT NOT NULL DEFAULT 'all' CHECK (alerts IN ('all', 'mentions', 'none'));
