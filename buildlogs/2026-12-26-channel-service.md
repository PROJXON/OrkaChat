# Channel service
Date: 2026-12-26 · Phase: 12

## Why
Team channels need rules, large-scale encryption and an admin log before they get screens.

## Gotchas
- Channel rules need OrkaAuth's `20270115000000_people_provisioning.sql` and its external function deployed; until then nobody has departments, roles or apps and any channel with rules admits no one.
- Nothing was run during the build; the typecheck came afterwards (see Follow-ups).
- Rule changes in OrkaAuth reach channels at the next people sync, up to 15 minutes later.

## Follow-ups
- The typecheck's only error was the route test's setup, which lacked the `PINS` object the Worker has needed since recovery PINs; not re-run after the fix.
