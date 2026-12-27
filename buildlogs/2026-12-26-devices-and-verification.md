# Devices and verification
Date: 2026-12-26 · Phase: 10

## Why
People need to cut off a lost device and notice when someone else's device joins a chat.

## Gotchas
- A removed device stays signed in and still holds the history key, so commits and key backup reads now need a signature from an unlocked device. Tabs opened before this change must be reloaded.
- A group can still hold a removed device until the next message, so making a verification code may first commit that removal.
