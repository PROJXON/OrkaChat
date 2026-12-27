# Dataflow

## Models
Outline; each phase settles its own columns.
```mermaid
erDiagram
  USER ||--o{ DEVICE : owns
  USER ||--o| HISTORY : has
  HISTORY ||--o{ HISTORY_KEY : backs_up
  CONVERSATION ||--o{ HISTORY_KEY : unlocks
  DEVICE ||--o{ KEY_PACKAGE : publishes
  USER ||--o{ MEMBER : joins
  USER ||--o{ TRAIT : has
  CONVERSATION ||--o{ CHANNEL_RULE : admits_by
  CONVERSATION ||--o{ CHANNEL_LIMIT : restricts_by
  USER ||--o{ ADMIN_LOG : acts_in
  USER ||--o{ BLOCK : blocks
  USER ||--o{ REPORT : sends
  CONVERSATION ||--o{ REPORT : reported_in
  CONVERSATION ||--|{ MEMBER : has
  CONVERSATION ||--o{ FORMER_MEMBER : remembers
  CONVERSATION ||--o{ EPOCH_LINK : chains
  CONVERSATION ||--o{ MESSAGE : holds
  CONVERSATION ||--o{ COMMIT : orders
  CONVERSATION ||--o{ CONVERSATION_DEVICE : encrypts_to
  CONVERSATION ||--o{ SWITCH : logs
  CONVERSATION ||--o| SWITCH_ASK : awaits
  DEVICE ||--o{ CONVERSATION_DEVICE : joins
  DEVICE ||--o{ MESSAGE : sends
  MESSAGE ||--o{ REACTION : gets
  MESSAGE ||--o{ FILE : carries
  CONVERSATION ||--o{ CHAT_FOLDER : stores_in
  CHAT_FOLDER ||--o{ FOLDER_ACCESS : shared_with
  USER {
    string id PK "OrkaAuth user ID"
    string orkahr_id "optional"
    string email
    string name
    string photo_url "optional"
    boolean active "can open OrkaChat"
    string status "available, busy, dnd (no alerts) or away"
    boolean status_hidden "appears offline: online, typing and reads not sent"
    boolean do_not_disturb "unused, replaced by status"
    datetime suspended_at "empty unless an admin suspended them"
    datetime warned_at "empty once they dismiss the warning"
  }
  BLOCK {
    string user_id FK
    string blocked_id FK
  }
  REPORT {
    string id PK
    datetime at
    string reporter_id FK
    string conversation_id FK "empty once the chat is deleted"
    string kind "direct, group or channel"
    string name "chat name at that time"
    string note
    string messages "the reporter's readable copy"
  }
  DEVICE {
    string id PK
    string user_id FK
    string public_key
    datetime admitted_at "empty while locked or removed"
    datetime verify_asked_at
    datetime verified_at "time of the MFA code"
    string code_check "set while asking for approval"
    string grant_data "history key from an old device"
    string name "browser and system"
    datetime created_at
    datetime seen_at "last opened"
  }
  HISTORY {
    string user_id PK
    string id "new after a fresh start"
    boolean has_pin "copied from the PIN object"
  }
  HISTORY_KEY {
    string history_id FK
    string conversation_id FK
    int epoch
    string data "encrypted epoch key"
  }
  KEY_PACKAGE {
    int id PK
    string device_id FK
    string data
    boolean last_resort "reusable"
    datetime expires_at
  }
  CONVERSATION {
    string id PK
    string kind "direct, group, channel"
    boolean encrypted "current state"
    boolean starts_encrypted "state before the first SWITCH"
    string direct_key "both user IDs, direct only"
    string name "groups, channels"
    string description "channels"
    string icon "channels, Drive file ID"
    datetime archived_at "channels, no new messages"
    string posting "channels: everyone, moderators"
    string owner_id FK "groups"
    boolean members_add "off: only the owner adds"
    boolean full_history "set at creation"
    int epoch "0 until the first commit"
    string group_info "lets a device join by itself"
    int last_seq
  }
  MEMBER {
    string conversation_id FK
    string user_id FK
    datetime joined_at
    int from_seq "sees only later messages; largest number until a channel joiner has keys"
    int read_seq
    string alerts "all, mentions, none"
    boolean moderator "channels only"
    boolean hidden "left out of this person's list"
    string nickname "direct only, seen only by this person"
  }
  FORMER_MEMBER {
    string conversation_id FK
    string user_id FK
  }
  EPOCH_LINK {
    string conversation_id FK
    int epoch "the one that opens it"
    string data "encrypted earlier key"
  }
  MESSAGE {
    string id PK "made by client"
    string conversation_id FK
    int seq "place in the chat"
    int change_seq "last change"
    string sender_id FK
    string sender_device_id FK "encrypted only"
    boolean encrypted
    int epoch "encrypted only"
    string body "base64 ciphertext or text"
    string details "unencrypted only: reply target, mentions, files, formatting"
    datetime sent_at
    datetime edited_at
    datetime deleted_at
  }
  REACTION {
    string message_id FK
    string user_id FK
    string device_id FK "encrypted only"
    int epoch "encrypted only"
    boolean encrypted
    string body "one person's emoji on the message"
    int seq "last change"
  }
  COMMIT {
    string conversation_id FK
    int epoch "the one it starts"
    string device_id FK
    string data
    string welcome "for added devices"
    string added "device IDs"
  }
  CONVERSATION_DEVICE {
    string conversation_id FK
    string device_id FK
    boolean removed
  }
  SWITCH {
    string conversation_id FK
    int number "counts up from 1"
    boolean encrypted "new state"
    int seq "last one before it"
    datetime at
    string user_id FK
    string device_id FK
    string payload "what was signed"
    string signature
    string ask "the accepted SWITCH_ASK"
  }
  SWITCH_ASK {
    string conversation_id PK "direct only"
    string user_id FK
    string device_id FK
    string payload
    string signature
  }
  TRAIT {
    string user_id FK
    string kind "app, department, role"
    string value "from OrkaAuth"
  }
  CHANNEL_RULE {
    string conversation_id FK
    string kind "app, department, role"
    string value
  }
  CHANNEL_LIMIT {
    string conversation_id FK
    string user_id FK
    boolean banned
    datetime muted_until "largest number until unmuted"
  }
  ADMIN_LOG {
    int id PK
    datetime at
    string actor_id FK
    string action
    string conversation_id FK
    string details "names, rules, IDs and settings"
  }
  FILE {
    string id PK "made by client"
    string name "normal files only, empty means encrypted"
    string conversation_id FK
    string user_id FK "uploader"
    string drive_id
    string message_id FK "empty until sent, and after delete"
    datetime expires_at "removed from Drive after this"
  }
  CHAT_FOLDER {
    string conversation_id FK
    boolean encrypted "one folder per kind"
    string drive_id
  }
  FOLDER_ACCESS {
    string conversation_id FK "normal folder only"
    string user_id FK
    string email "the one it was shared with"
    string permission_id "empty: no Google account"
  }
  DRIVE_TRASH {
    string drive_id PK "waiting to be removed from Drive"
  }
  DRIVE_FOLDER ||--o{ DRIVE_FOLDER_RULE : limits
  DRIVE_FOLDER {
    string id PK "Drive folder ID"
    string name "last known, may be empty"
  }
  DRIVE_FOLDER_RULE {
    string folder_id FK
    string kind "app, department or role"
    string value
  }
```
`MESSAGE.encrypted` is set per message and never changes, so both kinds sit in one timeline when a chat is switched. Encrypted bodies hold the text, reply target, mentions, formatting and file keys together. The text itself stays plain; formatting is a list of types with start and end positions in it. A `markdown` range marks raw Markdown, always the last part of the text, which the browser formats when showing it. A mention is a person's ID and name, or a marker: `everyone`, or `group:<org group name>`. The chat list request brings the user's own org groups, and the browser uses them to decide whether a marker means its user. `GET /api/conversations/<id>/org-groups` lists the org groups of the chat's other members, with counts, for the @ list.

`seq` never changes and sets the order. Every send, edit, reaction or delete takes the next number from `last_seq` and stores it as `change_seq`, so a client that asks for changes after its last number also learns of edits, reactions and deletions. Deleting empties `body`, removes the reactions and keeps the row.

An edit replaces the message's body in place, under the current epoch and device; older versions are not kept. It needs the chat's encryption to match the message's. A reaction follows the chat's current encryption, whatever the message's. Taking the last emoji off keeps the `REACTION` row with an empty list. Live events and catch-up carry only the reactions that changed, so clients merge them per person by `seq`.

A `REPORT` row exists only while the report is open; closing it deletes the row. The server fills in each message's sender and time itself, and marks the text as checked only when it matches an unencrypted message.

A reply stores only the target's ID. Clients fetch targets they haven't loaded, so a quote shows edits and deletions too.

### Search
| Index | Holds | Kept right by |
|---|---|---|
| `message_words` (D1 full-text table) | Unencrypted text only, matched to `MESSAGE` by row | Database triggers on send, edit and delete |
| `orkachat-search-<user>` (IndexedDB) | Encrypted chats' text, Drive cards, and the last chat list, people and (admins) taggable folders, sealed with its own device key | Text: reading each chat's changes by `change_seq`. Lists: shown at once, replaced by the server's answer |
| Conversation object memory | The chat's settings, members, mutes and blocks | Cleared by every change to them, and after 60 seconds |

The device index is built on the person's first search and then follows live changes while the page is open. It remembers how far it has read each chat, so later searches fetch only what is new. Messages whose key is missing are read again once the key arrives. Both indexes match the start of words, ignoring case and accents.

Online and typing are never in the database. The user object's running alarm marks a person as online. Read receipts come from `MEMBER.read_seq`, counting only messages after `from_seq`.

Sessions and used passes are not stored here: sessions live in cookies and OrkaAuth, passes in OrkaAuth. `notices` holds only the IDs of OrkaAuth notices handled in the last hour, to skip repeats. Recovery PIN data (salt, wrapped history key, tries left) lives only in the PIN Durable Object, one per person.

## Flows
### Alerts
The server sends nothing extra for an alert. Each open page or widget gets the message over its live connection, decrypts it, waits a moment in case it is read elsewhere, then checks Do not disturb, the chat's setting and mentions itself. The first one to record the message in `orkachat-alerts-<user>` (IndexedDB, chat IDs and positions only) shows the alert; the others stay quiet. The sound switch and the dismissed notice are saved per browser.

### End a session
A session deleted in OrkaAuth, by any kind of sign-out, or access taken away, queues a notice in the same transaction. The database then calls OrkaAuth's dispatcher at once, which posts the signed notice to `/auth/notice`; failed ones are retried by the once-a-minute dispatch. The Worker tells the person's user object to close the matching sockets (each is tagged with its OrkaAuth session ID, close code 4003). The browser reconnects at once and learns from the session check whether it is still signed in.

### Sync people
Every 15 minutes, when an admin presses Sync people, and at sign-in when the person is unknown or inactive, the Worker reads OrkaAuth's list of people who can open OrkaChat. Anyone missing from it becomes inactive. A failed, empty or malformed list changes nothing. If 5 or more people, and over half of them, are missing at once, nobody becomes inactive; the same goes for org groups, roles and apps. The log then says "people sync kept". After each successful sync, inactive people are removed from their groups and channels, and anyone who no longer fits a channel's rules is removed from it. The list also carries each person's org groups (kind `department`), roles and apps; if OrkaAuth leaves those out, the stored ones stay. When an admin edits who can join a channel or see a Drive folder, the Worker also asks OrkaAuth for the names of all org groups; nothing from that is stored.

A person fits a channel when they match at least one value of every kind of rule it uses. A channel without rules is open to everyone. A banned person never fits. Bans and mutes are kept apart from `MEMBER`, so leaving and rejoining doesn't clear them; being a moderator ends on leaving.

### Change a group's members
```mermaid
sequenceDiagram
  participant A as Member device
  participant C as Conversation object
  participant U as User object
  participant B as Other devices
  A->>C: add, remove or leave
  C->>C: check rules, save
  C->>U: group changed
  U-->>B: refresh list
  A->>C: MLS commit
  C->>U: new epoch
  U-->>B: fetch commits
  A->>C: epoch link, full history only
```
Any online member device commits if the first one doesn't, after a short random wait. If nobody is online, the next sender's device does it before its message is accepted. `FORMER_MEMBER` only keeps names for old messages.

### Send an encrypted message
```mermaid
sequenceDiagram
  participant A as Sender device
  participant C as Conversation object
  participant D as Database
  participant U as User object
  participant B as Other device
  A->>A: encrypt and sign with epoch key
  A->>C: ciphertext, epoch, message ID
  C->>C: check member, state, epoch
  C->>D: save with next seq
  C-->>A: seq
  C->>U: fan out
  U-->>B: ciphertext
  B->>B: check signature, decrypt
```
A changed encryption state is refused and never resent by itself; the person tries again after seeing the new state. A stale epoch is refused too, and so is a message while the group's devices differ from the members' current ones. In those two cases the device catches up, commits the missing change, encrypts again and resends with the same ID. `CONVERSATION_DEVICE` holds what committing devices report, since the server cannot read commits.

A message this device cannot decrypt shows a placeholder, never an error.

### Send an encrypted file
```mermaid
sequenceDiagram
  participant A as Sender device
  participant W as Worker API
  participant C as Conversation object
  participant G as Google Drive
  A->>A: encrypt with a new key
  A->>W: ciphertext, file ID
  W->>C: folder for this chat
  C->>G: create if missing
  W->>G: store ciphertext
  A->>C: message with file IDs
  C->>C: link files to message
```
The file's key, name and size travel inside the encrypted message. An uploaded file that is never sent expires after a day. Deleting a message expires its files at once; Drive removal is tried right away and again every 15 minutes until it works.

Deleting a group or channel erases all its rows in one batch, inside the conversation object. Its Drive folders and icon go to `DRIVE_TRASH`, which is emptied on the same schedule. Its `ADMIN_LOG` rows stay, with the channel ID moved into `details`. Deleting a direct chat only moves that person's `from_seq` to the end, so the chat returns with the next message; their devices then drop its older messages from the search index.

Channel icons sit directly in OrkaChat's Shared Drive. The Worker passes them on, and browsers keep them for a week; a new icon has a new address.

### Share a normal file
The upload is the same without encryption, and the file's name, size and Drive ID sit in `MESSAGE.details`. The conversation object compares `FOLDER_ACCESS` with who should have access (the `folder_members` view: active members who aren't suspended, while encryption is off) and changes Google's sharing to match, one run at a time per chat. It runs when the folder is first used and after each member or encryption change. The 15 minute job picks up chats that still differ; the nightly job also compares with Google's own list. Clients show Open and Edit only to people whose access is in place.

### Show a Drive card
A tagged file or folder is only a link in the message text. The reader's browser finds Drive links after decrypting, and asks the server about their file IDs in batches, without saying which chat they are in. The server answers only for listed folders the reader fits and what is inside them; anything else, errors included, stays a plain link. Browsers save each answer, encrypted, in the `orkachat-search-<user>` database. A saved card shows at once and is checked again if the last check was over 5 minutes ago or before a reload; if that check fails, the saved card stays. Each Worker instance keeps a folder's subfolder list for 1 minute.

### Turn encryption on or off
```mermaid
sequenceDiagram
  participant A as Asking device
  participant C as Conversation object
  participant B as Other person's device
  A->>C: signed ask, direct only
  C-->>B: chat changed
  B->>C: signed switch
  C->>C: check rules, save SWITCH
  C-->>A: chat changed
  A->>A: check signatures, remember
```
Every device keeps its own checked copy of the `SWITCH` log and takes the current state from it, not from the server's `encrypted` value. With an empty log, the state is `starts_encrypted`, which the device asks for once and remembers. `has_pin` is refreshed each time one of the person's devices checks its state, so it can be out of date until they open OrkaChat. An empty direct chat is set to start unencrypted if it is opened again while someone has no PIN. The notices in the chat are drawn from the same log. Groups and channels skip the ask, and keep their keys current while encryption is off.

### Unlock history on a new device
```mermaid
sequenceDiagram
  participant N as New device
  participant W as Worker API
  participant O as OrkaAuth
  participant P as PIN object
  participant A as Old device
  N->>W: ask to confirm
  W->>O: step-up page
  O-->>W: sign-in with fresh code time
  alt recovery PIN
    N->>W: PIN proof
    W->>P: guess
    P-->>N: server value, wrapped key
  else approval
    N->>W: code check
    W-->>A: device is asking
    A->>W: signed, encrypted history key
    W-->>N: encrypted history key
  end
  N->>W: read backed-up epoch keys
```
Devices back up each new epoch key soon after they get it, and retry later if that fails. A device looks in the backup only for epochs it does not have.

From OrkaChat's other address in the same browser, the approval path runs without the step-up: the locked page opens `/link` there and passes its device ID and code by `postMessage`; that page signs the approval.

### Notice a key change
When a later device is let in, the server tells everyone who shares a direct chat with that person. Their devices fetch the current keys and compare them with the ones they remember; they do the same on every connect and whenever a commit changes a group. Known keys, change times and verified marks are kept in the device's IndexedDB, never on the server.

## External integrations
| Service | Used for | Called from |
|---|---|---|
| OrkaAuth | Sign-in, MFA, people list, passes for the Aria panel | Worker API |
| OrkaAria (`ARIA_URL`) | Aria panel, in an iframe | chat client, full page only |
| Cloudflare R2 (`ORKA_CSS_URL`) | Shared `global.css`, cached 5 minutes; the local copy if it fails | Worker, `/global.css` |
| Google Drive | File storage, sharing, cards | Worker API |
