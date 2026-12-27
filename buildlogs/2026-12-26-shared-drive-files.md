# Files in unencrypted chats
Date: 2026-12-26 · Phase: 19

## Why
Members of an unencrypted chat should work on one Drive copy, with access that follows membership.

## Gotchas
- Google may store a different email than the one shared with (aliases), so access is matched by permission ID, never by email.
- Sharing without a notification email fails for addresses with no Google account; that error is how we detect them.
- Written from Google's documentation and not run against a real Shared Drive yet.
