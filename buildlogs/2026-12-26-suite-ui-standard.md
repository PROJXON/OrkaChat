# One UI standard for the five Orka apps
Date: 2026-12-26 · Phase: 25a, 25c, 25d, 25e

## Why
The five apps had drifted apart in buttons, labels, headings, dialogs and tooltips, and encrypted chats did not say so in the message area.

## Gotchas
- OrkaVault loads `ui-standard.css` inside the `components` layer, right after the kit. Outside a layer it would beat the app's own rules.
- Tooltips are drawn as a popover so they show above open dialogs. In the widget they stay inside the chat window's outline, because the iframe is clipped there.
- The design system's source is at 2.8.0, but its built files (`dist/`, gallery, proof) were not rebuilt.
