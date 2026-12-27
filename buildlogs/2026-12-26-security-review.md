# Security review
Date: 2026-12-26 · Phase: 23

## Why
Security problems had to be found and fixed before any real app connects.

## Gotchas
- The server can't check MLS key changes, so it must not trust a sender's list of removed devices. It marks only devices that really lost access.
- OpenMLS below 0.9.2 can keep a removed device in the group after an external commit, which chat relies on.

## Follow-ups
The first pass wasn't done item by item, so the OWASP Top 10 was gone through again with the user.
- People sync: a cut-off list from OrkaAuth would have removed people from chats for good.
- Session errors: trouble at OrkaAuth signed people out, and an error could lose a renewed session.
- Uploads: muted, blocked and read-only people could still add files to the shared Drive folder.
- Reports: one person could bury the others, and an admin could see and close one about themselves.
- Suspension: the search index, with message text, stayed on the device.
- Settings: static files lacked headers, and an http address could slip into production.
- Sign-in log: strangers could write made-up lines into it.
- OrkaAuth: made-up widget passes could stop the people sync.
