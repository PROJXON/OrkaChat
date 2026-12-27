# UX

## Users
<Who uses the app and their main goal, one line each.>

## Screens
| Screen | Route | Purpose |
|---|---|---|
| Home | `/` | Your status, conversation list, search names and messages, new conversation |
| Conversation | `/#/chat/<id>` | Read, send, reply to, react to, edit and delete messages, send and preview files |
| Settings | `/#/settings`; a dialog in the widget, without theme and account | Theme, recovery PIN, alerts, sound, hidden chats, devices and account |
| Encryption info | dialog, lock button in any conversation | What is protected, what the server sees, verify the person, turn encryption on or off |
| Chat settings | `/#/chat/<id>/settings`; inside the window in the widget | Details, alerts, members, encryption, report, block, leave, delete; group owners set who can add people, channel moderators who can post |
| Manage members | dialog, people button, 3 dots menu or chat settings | Groups and channels: who has access, add, remove, change roles; moderators also mute and ban; admins also change who can join. View members for everyone else |
| Channels | `/#/channels`; a dialog in the widget | Search channels the person may join, with icon and description: join, open, leave |
| Admin | `/#/admin`, owners and admins only | One card per section; reports: review and act; limits: who is suspended, banned or muted, lift; actions taken: the admin log; people: sync from OrkaAuth now; channels: create, edit name, description, icon and who can join, archive, restore; Drive folders: add, who can see files, remove, flag for folders OrkaChat can't open |
| Unlock | `/#/unlock`, on a locked device | Unlock from OrkaChat's other address, or confirm with a code, then PIN, another device or start fresh |
| Link | `/link`, small window opened by Unlock | Approves the other address, then closes |
| Docked bar | `/widget`, inside an Orka app | Unread count, your status, conversation list, new conversation, settings, conversation windows |
| FAQs | `/faq`, Help in the side panel | Answers for everyone signed in, on locked devices too |
| Developer docs | `/docs`, Help in the side panel | How to add team chat to an app; only for Dev, admins and owners |

## Flows
- Sign in: Home -> OrkaAuth (skipped when already signed in there) -> Home. No access, or OrkaAuth unreachable: a message page.
- Signed out elsewhere, access lost or suspended: an open page or widget switches to the same message screen without a reload, with Sign in if signed out. The widget also closes its conversation windows.
- Docked bar: Team chat button -> open list <-> collapsed bar -> closed. State is kept between the app's pages. Opening Aria collapses it, and the reverse.
- Conversation windows: choose a conversation in the bar -> window beside it <-> minimized -> closed, or open the same chat on the full page. The newest sits next to the bar; ones that don't fit stay hidden until there is room. With no room beside the bar, one window takes the bar's place (full screen on phones) and minimizing goes back to the list. Closing the bar closes the windows.
- First use: chat works at once; the full page offers to set a recovery PIN (Not now is allowed), and a notice stays above the list until it is set. New direct and group chats start unencrypted, marked "Not encrypted", until everyone in them has a PIN. Turning encryption on without a PIN asks for one first.
- Locked device: a notice above the list links to Unlock. Unencrypted chats work; encrypted ones can't be read or written.
- Other address, same browser: Unlock -> Unlock from the other address -> small window -> Home. No code or PIN.
- New device: Unlock -> OrkaAuth code -> recovery PIN, or a code typed on an old device (Review in its notice), or start fresh -> Home. The docked bar only links to the full page.
- Remove a device: Settings -> Your devices -> Remove -> confirm. That device goes to Unlock.
- Verify a person: lock button, or Verify in the key change alert -> compare the code by voice or in person -> The codes match. The lock becomes a shield until the person adds a device.
- Turn encryption off in a direct chat: lock button or chat settings -> Ask to turn it off -> the other person sees the request in the chat -> Turn off or Keep encryption. Turning it on, and any change in a group or channel, takes effect after one confirmation. Every change leaves a notice in the chat.
- Ask Aria: Aria button in the full page's top bar (on phones, in More) -> panel <-> round corner button -> closed. The state is kept when the page reloads. Without `ARIA_URL` the button says Aria is coming soon.
- Feedback: side panel footer (on phones, More) -> pick a kind -> fill in the form -> Send checks it and says sending is coming soon. Nothing is stored.
- Sign out: profile menu -> OrkaAuth's My apps.
- Start a conversation: New conversation -> find a person -> Conversation (the existing one if there is one).
- Start a group: New conversation -> New group -> name, history choice, people -> Conversation.
- Leave or be removed from a group: it disappears from the list and its open view closes. If the owner leaves, the longest-standing member takes over.
- Join a channel: Channels -> Join -> Conversation. Leaving, or no longer fitting its rules, removes it from the list and closes its open view.
- Archive a channel: Admin -> Archive -> confirm. Members keep reading it, with a note in place of the message box, until it is restored.
- Chat menu: 3 dots beside a chat -> Edit, Manage members, Settings, Hide, Report, Block in direct chats, and Delete, or Leave for people not in charge of it. In a direct chat, Edit sets a private nickname and Manage members starts a new group with that person.
- Hide a chat: 3 dots -> Hide. It leaves the list and the unread total but still sends alerts. Settings -> Hidden -> Unhide.
- Delete a chat: 3 dots or chat settings -> Delete -> confirm. A group or channel is erased for everyone and closes on their screens. A direct chat disappears only for the person deleting it, and returns without its old messages when someone writes.
- Moderate a channel: Manage members -> type a name in the add box, or open a member's role menu -> choose -> confirm. The add box lists only those who fit the channel's rules. Someone who can't post sees why in place of the message box.
- Report: More on someone's message, or 3 dots or chat settings for the whole chat -> read what is sent, add a note -> Send report. A person can have 10 open reports.
- Handle a report: Admin -> Review -> remove messages, warn, remove from the channel, ban or suspend -> Close report, which erases the copy. Admins don't see reports holding their own messages; owners see all. A warned person sees a notice above their list until they choose I understand. A suspended person sees a message page.
- Block a person: 3 dots or chat settings in a direct chat -> Block -> confirm. A note replaces the message box until they are unblocked. The other person only sees "Not sent."
- Message actions: hover, keyboard focus or a tap on a message shows React, Reply and More.
- Format text: buttons above the text or shortcuts; it looks formatted while typing. Enter sends, Shift+Enter starts a new line or list item.
- Send Markdown: .md button -> paste text or a .md file in the box -> send. It shows formatted once sent, below anything typed in the message box; editing brings the raw Markdown back. Enter in the box starts a new line. Previews, quotes and alerts show it raw.
- Reply: Reply icon -> send. Choosing the quote goes to the original, loading older messages if needed.
- Search: type in the list's search box -> matching conversations, then messages, newest first -> choose one to open it at that message. If any chat has had encryption off, Search unencrypted messages adds those to the same list; only that button sends the words to the server.
- Tag a Drive file or folder: type @ and its name, or use the folder button in the message box, every chat -> choose -> its link is added to the text. Tagged and pasted links show a card with name, type, owner and Open to people who can see the file; others see only the link.
- Attach files: paperclip in the message box -> choose files -> send, with or without text. Each file shows as a card with Download, plus Preview for PDF, CSV, PNG and JPG. Files sent while encryption is off also preview Word and Excel. While it stays off, people with Drive access also get Open in Drive, and Edit in Google's editor for Word and Excel, both in a new tab.
- Choose who can join a channel or see a Drive folder: Admin -> Edit -> Everyone, or Specific people -> search org groups, roles and apps in one list -> Save.
- Mention: type @ -> choose a member, everyone or an org group (the last two in groups and channels only), listed above Drive files. `@everyone` also works typed in full. Those named see the message highlighted and get a mention alert unless the chat is muted.
- Edit: More -> Edit -> change the text in the message box -> Save. Escape or Cancel brings the unsent draft back.
- Failed message: stays in the conversation with Try again and Discard. It is lost if the page closes.
- Reading: messages count as read when the conversation is on screen and scrolled to the end. The sender sees "Seen", or up to two names and a count in groups and channels, under their newest message that someone has read.
- Turn on alerts: Turn on in the notice above the list, or in Settings -> the browser asks. In the widget both link to Settings on the full page. Not now hides the notice in that browser.
- Alerts: a new message in a chat not being read -> one browser alert and sound -> choose it to open the chat. It goes away once the chat is read.
- Mute or mentions only: chat settings -> Alerts. A muted chat keeps its own unread count but leaves the total.
- Set your status: status button above the list -> Available, Busy, Do not disturb, Away or Appear offline. It applies on every device and stays until changed. People with a direct chat see its color while the person is online. Do not disturb also stops alerts and sound; unread counts still show.
- Appear offline: others no longer get the person's status dot, typing or read receipts; the person still sees theirs. Receipts already on someone's screen stay until they reopen the chat.
