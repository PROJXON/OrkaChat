# Sign-in and people
Date: 2026-12-24 · Phase: 03

## Why
OrkaChat needs to know who is signed in, their role, and everyone they can message.

## Gotchas
- Half of this phase lives in OrkaAuth: its `20270113000000_orkachat_access.sql` migration and both Edge Functions must be deployed before OrkaChat can sign anyone in.
- The OrkaAuth migration edits two existing functions by text replacement, so it stops with an error if their scope list has changed.

## Follow-ups
- The Worker types lack `URL.canParse` and `Headers.getSetCookie`, so the address check is a pattern and the test casts.
- Local testing runs against OrkaAuth's local stack, so `.dev.vars` points there; production needs its own values.
- A `people sync failed: 401` means OrkaAuth refused the service key; the `external.refused` log line gives the reason (here, a revoked key).
