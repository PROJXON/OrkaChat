# Go-live preparation
Date: 2026-12-26 · Phase: 26

## Why
Get everything ready so OrkaChat can be deployed to Cloudflare's free plan by following one list of steps.

## Gotchas
- The free plan allows one rate limit per domain, matched on the path only, and has no usage alerts.
- Chat shows only in apps under its own parent domain, because its session cookie isn't sent across parent domains.
- Cloudflare's database history can't be cleared, so deleted OrkaHR messages stay restorable for 7 to 30 days.
