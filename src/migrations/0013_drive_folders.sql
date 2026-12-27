CREATE TABLE drive_folders (
  id TEXT PRIMARY KEY,
  name TEXT
);

CREATE TABLE drive_folder_rules (
  folder_id TEXT NOT NULL REFERENCES drive_folders (id),
  kind TEXT NOT NULL CHECK (kind IN ('app', 'department', 'role')),
  value TEXT NOT NULL,
  PRIMARY KEY (folder_id, kind, value)
) WITHOUT ROWID;
