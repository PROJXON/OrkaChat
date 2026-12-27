# Conversation windows
Date: 2026-12-26 · Phase: 08

## Why
Conversations had to open in a new tab; people need several beside the app they are working in.

## Gotchas
- Moving the iframe in the host page reloads it, so its wrapper is made once and only restyled.
- The clip cuts off the iframe's own shadow; separate shadow boxes sit behind it.
- The iframe can now be wider than 760px, so the full page's wide-screen styles reach the widget; scope them to the side panel.
