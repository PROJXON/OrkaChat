# Live status
Date: 2026-12-26 · Phase: 16

## Why
People need to see who is online, typing and has read a message, with a way to hide their own.

## Gotchas
- The user object's alarm doubles as the "is online" mark, so any other use of that alarm would break online dots.
- Joining sets `read_seq` to the newest message, so receipts must also check `from_seq` or new members seem to have read old messages.
