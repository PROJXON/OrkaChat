# Channel screens
Date: 2026-12-26 · Phase: 13

## Why
The channel service had no screens: people couldn't find or join channels, and admins couldn't manage them.

## Gotchas
- The channel API returns every channel to admins, so the Channels dialog filters by `can_join` or joined itself.
- Changes reach members live. Someone who only now fits a channel sees it when they next open the Channels dialog.
