# Go-live preparation
Date: 2026-12-26 · Phase: 26

## Why
Get everything ready so OrkaChat can be deployed to Cloudflare's free plan by following one list of steps.

## Gotchas
- The free plan allows one rate limit per domain, matched on the path only, and has no usage alerts.
- Chat shows only in apps under its own parent domain, because its session cookie isn't sent across parent domains.
- Cloudflare's database history can't be cleared, so deleted OrkaHR messages stay restorable for 7 to 30 days.

## Follow-ups
- License: the MIT text didn't match the other Orka apps.
- Sync people button: newly added users took up to 15 minutes to appear.
- First sign-in failed with "can't check your sign-in" because the people key didn't exist in the live OrkaAuth. Its audit log (`external.auth_failed`) gives the reason; `invalid` means an unknown key.
