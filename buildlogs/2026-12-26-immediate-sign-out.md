# Immediate sign-out
Date: 2026-12-26 · Phase: 22c

## Why
Signing out or losing access in OrkaAuth has to end chat at once, open connections included.

## Gotchas
- Deploy OrkaAuth's migration and admin function before chat: chat refuses everyone until the session check returns groups.
- The OrkaAuth migration and the chat test suite were not run in the VM (no database access; the test tool's Linux part isn't installed).
- OrkaAuth accepts only public https webhook addresses, so a plain localhost chat can't be registered for notices.

## Follow-ups
- Webhook setup moved to phase 26: OrkaAuth refused the localhost address, so notices reaching chat are untested until go-live.
