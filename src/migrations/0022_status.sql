ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'busy', 'dnd', 'away'));
UPDATE users SET status = 'dnd' WHERE do_not_disturb = 1;
