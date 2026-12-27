# Help and developer docs
Date: 2026-12-26 · Phase: 25b

## Why
People had no answers about encryption, PINs and devices inside the app, and developers had only a guide in the code.

## Gotchas
The help pages are separate from the chat page, so links to chat views start with `/#/`, not `#/`. Sign-in remembers only `/faq` and `/docs` as places to return to.

## Follow-ups
- Chat panel on the help pages: it disappeared there, unlike on Settings and Admin. A new chat with no messages is lost on a page change, so "New conversation" opens the finder on the chat page (`#/new`).
- "Same key" label removed: it looked out of place beside the plain lock of other chats.
- Encryption pop-up reworked: it was a clunky wall of text with uneven spacing.
