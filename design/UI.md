# UI

## Tokens
OrkaOS V2, copied unchanged from OrkaAria into `src/public/tokens.css`. Colors live only there; the favicon is the one exception.

## Components
- Page shell (`src/src/shell.ts`): side panel, top bar, theme switch, profile menu, main pane. The top bar, side panel footer and profile menu follow the suite shell spec in OrkaHR `design/UI.md`; OrkaChat has no global search or alerts bell. `gatePage` shows a single message when someone can't get in. Styles in `src/public/app.css`.
- Help pages (`helpPage` in `src/src/shell.ts`): separate pages in the same frame. The side panel shows the live chat list (`src/public/help.js`), and its links open the chat page. On a locked device it shows only a link back to the chats.
- Feedback pop-out (`src/public/feedback.js`, `feedback.css`) and select style (`select-pill.css`): copied from OrkaAria; only the Feedback wording differs.
- Aria panel (`src/public/chat/aria.js`): 420px on the right, or a round button in the corner when minimized. From 1200px wide the page makes room for it; narrower, it covers the page.
- Chat parts (`src/public/chat/`): conversation list, conversation view, person finder and connection status. Each takes the shared store, and none knows about the page around it.
- Docked bar (`widgetPage` in `src/src/shell.ts`, `src/public/chat/dock.js`): title with unread badge, settings (hidden while the device is locked), open in a tab, close; the conversation list below when open. It follows the host app's theme, not the saved one, and fills the screen on phones. Minimized on phones, it is a 56px round button with the unread badge.
- Conversation window (`src/public/chat/window.js`): same frame as the docked bar (`.dock`) around the shared conversation view, with name, unread badge, open in a tab, close. Dialogs and menus opened from a window or the bar sit over it and stay inside its outline, because the iframe is clipped there.
- Encryption line (`securedLine` in `src/public/chat/message-view.js`): plain text with a lock, above the messages of every encrypted chat.
- Encryption button (`src/public/chat/encryption.js`): a lock, or a shield once the person is verified. It sits in the conversation header, and in the window's bar in the widget.
  In full-history groups and channels its tooltip says new members get the same key. It opens a pop-up of short icon rows, with the longer details collapsed. With encryption off it is an open lock reading "Not encrypted". Conversation list rows show the same closed or open lock.
- Alert controls (`src/public/chat/alert-settings.js`): notice, settings card and per-chat choice, shown on the chat's settings page. Muted chats show a crossed-out bell in the list.
- Message actions (`src/public/chat/message-view.js`): a small bar over the top edge of the bubble, so it takes no width in narrow windows. React opens the fixed set of emoji; More opens Edit and Delete. Both use `openMenu` (`message-menu.js`), as do the 3 dots beside every chat in the list and the role menus in Manage members.
- Message box (`src/public/chat/composer.js`, `editor.js`, `mentions.js`): shared by the page and the widget windows. An editable area with a formatting toolbar: bold, italic, strikethrough, code, two kinds of list, then an emoji picker (`emoji-picker.js`) and a .md button that opens a Markdown box under the toolbar (`markdown-box.js`). Text pasted in the editable area loses its formatting. A bar above it shows the message being replied to or edited; typing @ lists people, then everyone and org groups (groups and channels only), then Drive files and folders, with pulsing placeholder rows while Drive is searched.
- New group dialog (`src/public/chat/group-dialogs.js`): shares the people search with the person finder.
- Manage members (`src/public/chat/members.js`): one pop-up for groups and channels, modelled on Google Drive's Share: an add box with chips, people with a role menu each, then General access. While people are being added, only the add box shows.
- Chat settings (`src/public/chat/chat-settings.js`): a card per topic, like Settings. It replaces the conversation in the main pane, or inside the window in the widget, where the gear switches back and forth.
- Channel icon picker (`src/public/chat/icon-picker.js`): the preview is the saved picture; drag or arrow keys move it, a slider zooms.
- Admin page (`#admin` in `src/src/shell.ts`, `src/public/chat/admin.js`, `admin-drive.js`, `admin-people.js`): a card per section, like Settings. The server leaves it out of the page for members. Channels and Drive folders share one picker for who gets access (`rulePicker`), in the wide form dialog.
- Avatars show initials; photos are not loaded. Channels with an icon show it as a rounded square. In direct chats a dot (`.ok-av.online`) means online: green available, red busy, red with a bar do not disturb, amber away.
- Status picker (`src/public/chat/status-picker.js`): a pill with the same dot, the status and a dropdown, first above the chat list on the page and in the docked bar. The collapsed side panel shows only the dot.
- Icons: a sprite in `src/src/icons.ts`, taken from OrkaAria's set. The channel icon (hash), the open lock, the folder, the bells, the reply arrow, the crossed-out eye, and the reaction, emoji, formatting, mute and ban icons are Lucide's; Aria lacks them.

## Conventions
- Tables become labelled cards when they run out of room, by the table's own width (container query), not the screen's: under 480px, or under 900px with 5 or more columns. Each cell needs `data-label`; the table has `ok-cards`, plus `is-text` for tables of long text. The same rules are in OrkaAria, OrkaAuth, OrkaHR and OrkaVault.
- Buttons, fields, headings, dialogs, tooltips, empty and error states follow `ref/ui-standard.md`, shared by all five Orka apps. Tooltips are `data-tip`, never `title`.
- Themes: Light (default), Hybrid, Dark, saved in the browser. Hybrid is Light with a dark background.
- At 760px and narrower one view shows at a time: the conversation list, a conversation or its settings, channels, settings or admin, under a 52px bar (icon, app name above the page title, profile) and above four tabs: Chats, Channels, Settings, More. More opens a sheet from the bottom with the rest of the side panel's links and Aria. An open chat hides the bar and tabs; its own header has the back button. The theme switch is in the profile menu and settings. These rules are in `src/public/mobile-nav.css`, identical in OrkaAria; OrkaHR, OrkaAuth and OrkaVault share their own version. Wider, the side panel holds the list and can collapse to a rail.
- On touch phones the control size tokens are raised in `mobile-nav.css`: 44px buttons and text boxes, 36px small buttons, dropdowns unchanged. Text in pills, tabs, menus and labels wraps instead of running out.
- The speech bubble used by the Team chat button is OrkaChat's mark.
