# Message search
Date: 2026-12-26 · Phase: 17

## Why
People need to find old messages, but the server must not learn what they look for in encrypted chats.

## Gotchas
- D1 can't export a database that has a full-text table. Drop `message_words` and its triggers first, then recreate and refill them.
- Keep each trigger in a migration on one line: the test database splits SQL at line-ending semicolons.
