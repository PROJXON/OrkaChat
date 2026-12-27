# Group chats
Date: 2026-12-26 · Phase: 11

## Why
Groups need keys that follow the membership, with a choice of what new members can read.

## Gotchas
- Replaying old commits needs past members' devices too; with only current ones, a device that was offline during a removal drops the group.
- Someone who has never opened OrkaChat has no keys, so messages sent before their first visit stay unreadable for them unless the group has full history.
