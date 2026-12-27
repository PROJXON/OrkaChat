# Caching and speed
Date: 2026-12-26 · Phase: 22d

## Why
Every request waited for OrkaAuth, then the person, then its own data, and every send read the chat's settings and members again.

## Gotchas
- A throwaway Worker checked the server part with a stand-in for OrkaAuth: mute, removal, block and people sync all counted on the next send. The browser part was only syntax checked, not opened in a browser.
- A saved chat list's newest message may have been deleted since, so it is dropped when the fresh list names another one.
