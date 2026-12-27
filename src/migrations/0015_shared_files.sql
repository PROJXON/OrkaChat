ALTER TABLE files ADD COLUMN name TEXT;

CREATE TABLE folder_access (
  conversation_id TEXT NOT NULL REFERENCES conversations (id),
  user_id TEXT NOT NULL REFERENCES users (id),
  email TEXT NOT NULL,
  permission_id TEXT,
  PRIMARY KEY (conversation_id, user_id)
) WITHOUT ROWID;

CREATE VIEW folder_members AS
  SELECT f.conversation_id, u.id AS user_id, u.email
  FROM chat_folders f
  JOIN conversations c ON c.id = f.conversation_id AND c.encrypted = 0
  JOIN members m ON m.conversation_id = c.id
  JOIN users u ON u.id = m.user_id AND u.active = 1
  WHERE f.encrypted = 0;
