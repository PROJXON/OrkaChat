CREATE VIRTUAL TABLE message_words USING fts5(body, tokenize = "unicode61 remove_diacritics 2");

INSERT INTO message_words (rowid, body) SELECT rowid, body FROM messages WHERE encrypted = 0 AND body IS NOT NULL;

CREATE TRIGGER message_words_added AFTER INSERT ON messages WHEN new.encrypted = 0 AND new.body IS NOT NULL BEGIN INSERT INTO message_words (rowid, body) VALUES (new.rowid, new.body); END;

CREATE TRIGGER message_words_changed AFTER UPDATE OF body ON messages WHEN new.encrypted = 0 BEGIN DELETE FROM message_words WHERE rowid = old.rowid; INSERT INTO message_words (rowid, body) SELECT new.rowid, new.body WHERE new.body IS NOT NULL; END;
