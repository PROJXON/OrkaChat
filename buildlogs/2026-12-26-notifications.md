# Notifications
Date: 2026-12-26 · Phase: 21

## Why
People need to notice new messages in any Orka app without encrypted text leaking.

## Gotchas
- Browsers refuse permission requests inside an iframe, and some report "denied" there before anyone was asked, so the widget offers its link in both states.
- Sound in the iframe needs `allow="autoplay"` and an earlier click on the page. When it is blocked, the browser alert uses the system sound.
- Chrome on Android can't show alerts from a page without a service worker, so phones only get the sound.

## Follow-ups
Not yet run or typechecked when this was written.
- Message actions: reply and reactions were hidden in the three-dot menu and hard to find.
- Rich text: the message box had no formatting. It relies on `document.execCommand`, which is deprecated but is the only built-in way to keep undo working; the Code button edits the page directly, so undo may skip it.
- Channel moderation: there was no way to add people to a channel or deal with a disruptive member.
- Channels page: a bare pop-up list didn't tell people what a channel is for.
- Chat menu and settings page: actions were spread over different pop-ups per kind of chat, and chats could not be hidden or deleted.
- Manage members: the group and channel pop-ups differed; one familiar layout replaces both. D1 full-text rows have no delete trigger, so erasing a chat removes them itself.
- Widget settings: a chat hidden from the widget could only be brought back on the full page. Turning on browser alerts still needs the full page, because browsers refuse that request inside another site's iframe.
- Widget dialogs and menus: the iframe is clipped to the bar and windows, so the wide channel form, message menus and New group opened from a window could be cut off or invisible while blocking everything else.
- Suite shell: the top bar, side panel footer and profile menu differed from OrkaHR, OrkaVault, OrkaAuth and OrkaAria. Feedback is a placeholder that sends nothing.
- Aria panel: the Aria button did nothing here. OrkaAuth answers 403 to the pass request unless OrkaChat is active and marked First party, OrkaAria is active, and the user has an OrkaAria role and no agreements waiting.
- Drive cards: they took a while to reappear on returning to a chat, because answers were kept only in memory for 5 minutes and the server walks the Drive folders again on each lookup.
