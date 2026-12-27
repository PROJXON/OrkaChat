# Direct message screens
Date: 2026-12-25 · Phase: 06

## Why
Two people need to chat, encrypted, on the full page, with parts the widget can reuse.

## Gotchas
- A conversation snapshot can already include messages that then arrive live. The store tracks the last change it has counted, or unread counts double.
- Deleted messages stay in the store as markers, so a slower page of history can't bring them back.
- Not run or tested in a browser yet.
