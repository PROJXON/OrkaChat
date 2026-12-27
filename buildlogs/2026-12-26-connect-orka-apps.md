# Connect the Orka apps
Date: 2026-12-26 · Phase: 24

## Why
The Team chat button said "coming soon" in every app but OrkaHR, which had its own chat.

## Gotchas
- Apps that sign in without a page reload must send `orka-chat-start`, or the unread count stays off until the button is pressed.
- OrkaAria's tooltips use `::after`, so the unread badge uses `::before`.
- The new pass routes are type checked only: Vitest can't start on Linux in OrkaAria, OrkaAuth and OrkaHR, because their installed packages lack the Linux parts.
