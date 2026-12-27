# Fitting Cloudflare's free plan
Date: 2026-12-26 · Phase: 22e

## Why
Chat has to run on the free plan for up to 50 daily users, on an account shared with OrkaAria and OrkaHR.

## Gotchas
- The 5 minute sign-in reconnects cost more than messages: each one loaded the chat list twice and asked every contact's object whether they were online.
- A browser can't see why a WebSocket was refused, so it asks `GET /api/live` afterwards to learn about a spent object limit.
