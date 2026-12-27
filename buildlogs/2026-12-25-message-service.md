# Message service
Date: 2026-12-25 · Phase: 04

## Why
Encryption and the chat screens need a server that stores, orders and delivers messages without reading encrypted ones.

## Gotchas
- Nothing was run: no typecheck, migration or live test.
- Wrangler does not pass Durable Object bindings down to `env.local`, so they are listed twice in `wrangler.jsonc`.
- Files that import `cloudflare:workers` break the Node tests; `route.ts` and what it imports may only use their types.
