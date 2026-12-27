# Server cleanup
Date: 2026-12-26 · Phase: 22a

## Why
Caching (22d) needs simple server code with each access rule in one place.

## Gotchas
- `chat/access.ts` must import nothing: other files build SQL from it while they load, and the server files import each other in circles.
- The typecheck was not run in this session.
