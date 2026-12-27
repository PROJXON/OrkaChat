# Widget and docked bar
Date: 2026-12-26 · Phase: 07

## Why
Orka apps need team chat on their own pages without a second sign-in.

## Gotchas
- The host app's exact address must be in `WIDGET_ORIGINS`, or the iframe is refused.
- One at a time needs the matching OrkaAria version deployed; an older one never sends or hears `orka-widget`.
