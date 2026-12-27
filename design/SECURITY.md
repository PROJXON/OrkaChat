# Security

## Trust boundaries
```mermaid
flowchart LR
  subgraph Untrusted
    Host([Orka app page])
    Client([chat client])
    Aria([OrkaAria iframe])
  end
  subgraph Server
    API[Worker API]
  end
  subgraph Data
    DB[(Database)]
    Drive{{Google Drive}}
  end
  Host -->|origin allowlist| Client
  Aria <-->|"origin check"| Client
  Client -->|"session, membership, schema"| API
  API -->|ciphertext| DB
  API -->|service account| Drive
```
The server is trusted to deliver messages, enforce membership and serve honest code. It is not trusted with the content of encrypted chats.

### What the server can see
| Data | Encrypted chat | Unencrypted chat |
|---|---|---|
| Message text, replies, reactions, mentions | No | Yes |
| Search words | No, unless the person also chooses Search unencrypted messages | Yes |
| Who is in the chat, chat name, roles | Yes | Yes |
| Who sent something, when, and its size | Yes | Yes |
| Who edited or reacted to which message, and when | Yes | Yes |
| Online, chosen status, typing, read position | Yes | Yes |
| Alert settings: muted, mentions only | Yes | Yes |
| Uploaded file name and content | No | Yes, and so can Google |
| Uploaded file size, time and uploader | Yes | Yes |
| Tagged or pasted Drive files | Yes, which file and who looked it up | Yes |
| Device list and public keys | Yes | Yes |
| Private keys, recovery PIN | No | No |
| Reported messages | Yes, the reporter's copy | Yes |

### Limits users must be told about
- The server sends the code that does the encrypting. Whoever controls the deployment could send code that leaks keys or text. Encryption protects against a leaked database, a curious admin and Google, not against a malicious release.
- The server controls the device lists, so it could try to add a device. The key change alert and verification are how people notice.
- Drive cards are looked up by the server, even in encrypted chats. Text typed after @ is sent to the server and Google to search Drive, unless it is a member's full name.
- The server could hold back a message, edit or reaction, or show an earlier signed one again. It can't make one up. The time and order of messages are its word.
- Any member can copy or report what they can read.

Browser alerts for encrypted chats show the chat and sender but never the text, because the operating system may keep alerts in readable form.

## Encryption
Protocol: MLS (RFC 9420), ciphersuite `MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519`. Library: OpenMLS, pinned to 0.9.2 (before 0.7.1 there is a secret tree advisory), compiled to WebAssembly.

Why OpenMLS: SRLabs audited it, while ts-mls states it has had no formal audit. Cost: upstream builds the browser target in CI but does not test it, and ours has no browser tests yet. SRLabs found 8 issues; 7 are fixed since 0.8.1 and one, rated low, was still open in May 2026. OpenMLS's announcement doesn't mention WebAssembly, so treat our build as not audited. 0.9.2 has the fixes for all 7 advisories published by December 2026; stay on it or later, because older versions could let a removed device read on after an external commit.

| Case | How |
|---|---|
| Several devices per person | Each device is its own MLS member with its own keys. A direct message is a group of both people's devices. |
| Offline devices | Each device uploads single-use KeyPackages plus one reusable last resort. |
| Message content | Encrypted with AES-256-GCM (Web Crypto) under a key taken from the MLS exporter for the current epoch, and signed by the sending device. |
| Join, leave, remove | An MLS commit starts a new epoch. A removed device never gets later keys. |
| Device not in the group | It adds itself with an MLS external commit. It reads only from then on. |
| Who is in the group | Every device in the group must match the server's list of devices, by person, ID and public key; otherwise the client leaves that epoch unread. The list keeps past members' devices so older epochs can be checked. Devices also remove any that no longer belong to a current member. |
| New members: from joining onward | They get only the epoch keys from their join on, and the server withholds earlier messages. |
| New members: full history | Each epoch's key and device list is stored encrypted under the next epoch's key, so a member can walk back but a removed one can't go forward. The lock's tooltip, its pop-up and the chat's settings say so. The setting is fixed at creation, and devices remember it. |
| Same person, new device | Epoch keys come from the encrypted backup or an approving old device. |
| Large channels | The joiner adds itself with an MLS external commit, after the server checks the channel rules, so no one else has to be online. Without full history, messages count from that commit, so a joiner never sees one they can't open. Removals are batched into one commit, made before the next message is accepted. Each device keeps one list of the channel's devices instead of one per epoch. |
| Account turned off | The server cuts access at once and removes the person from groups at the next people sync. An online member device commits the removal; no message is accepted before that. |

Using epoch keys rather than MLS's per-message keys is deliberate: messages are kept until deleted and must be readable on new devices, so keys have to be kept anyway. The cost is that a stolen epoch key opens every message of that epoch. With full history, a device that joined by itself needs one earlier member device online to add the missing link.

### Turning encryption on or off
| Chat | Off | On |
|---|---|---|
| Direct | One person asks, the other accepts | Either person |
| Group | Owner | Owner |
| Channel | Admin who is a member | Admin who is a member |

- A new direct or group chat starts unencrypted while anyone in it has no recovery PIN; new channels start encrypted. The starting state is the server's word: a device accepts it once and then keeps it, so the server can't later claim a chat with messages started unencrypted. A dishonest server could start a new chat unencrypted; the chat then shows "Not encrypted".
- In a direct chat, encryption can be turned on only once the other person has an unlocked device.
- Every ask and change is signed by an unlocked device and names the chat, the change's number and the new state, so it can't be replayed. In a direct chat, turning it off needs both people's signatures.
- The client believes only this signed log. If the server claims another state, sending is blocked. A readable message shows only if the log says encryption was off at that point.
- Limits: who owns a group or is an admin is the server's word, and so is the point in the chat where a change took place. In a direct chat, a signing key of the other person not seen before raises the key change alert. Groups and channels show only who made the change, so a dishonest server could make one up there; members would see the notice and "Not encrypted".

## Device keys
Result, from browser documentation and not yet tried on the real addresses: browsers separate iframe storage by the top-level page's parent domain. An OrkaChat iframe on one address would share keys between all `*.projxon.com` apps, but get separate, empty storage inside a `*.draipify.com` app. Safari may also clear storage in cross-site iframes.

Choice: OrkaChat answers under both parent domains and the widget uses the matching one, so the iframe is never cross-site. The addresses are `orkachat.projxon.com` and `orkachat.draipify.com`. An app must load the one on its own parent domain, because the session cookie is `SameSite=Lax`.
- Keys are shared between the apps and full page of one parent domain. The two domains keep separate device keys.
- Someone using both has two devices in the same browser. An unlocked one can approve the other (New devices).
- Private keys, group state and epoch keys live in IndexedDB, one database per person, encrypted with a non-extractable Web Crypto key. This stops casual copying, not code running on OrkaChat's own address.
- The search index is a separate IndexedDB database, encrypted the same way. It also holds saved Drive cards (file name, type, owner) and the last chat list, people and taggable folders, so someone who lost access may see old ones until the server answers. It is deleted on sign-out, when the page learns the session ended, and when someone else opens OrkaChat in that browser. If the session ends with no OrkaChat page open, it stays, encrypted, until then.
- Clearing browser data removes the device. The PIN or another device brings history back.

## Auth
OrkaAuth signs people in; a one-time pass opens the widget session. The Worker checks session, active account and role on every request.
```mermaid
sequenceDiagram
  participant H as Orka app server
  participant C as Widget in browser
  participant W as Worker API
  participant O as OrkaAuth
  H->>O: ask pass for user
  O-->>H: pass, 60 seconds
  H-->>C: pass
  C->>W: POST pass
  W->>O: redeem once
  O-->>W: session handle
  W-->>C: handle cookie
  C->>W: next request
  W->>O: handle still alive?
  O-->>W: user ID, groups
```
- A page sign-in uses OrkaAuth's code flow with PKCE. Tokens and the handle sit only in HttpOnly cookies; a browser holds one or the other.
- Every request asks OrkaAuth whether the session is alive and which groups the person has now; answers are never reused. No answer means refused. Database reads may start before the answer, for the person the cookie last belonged to, but nothing is sent unless the check passes for that same person. Writes wait for it.
- The conversation object keeps members, mutes and blocks in memory to decide who may post. Any code that changes them must clear it (`forget`, or a call that does); it also expires after 60 seconds.
- Pages send the user ID they were opened for (`x-chat-user`). If the browser's session now belongs to someone else, the server answers "signed out", so an old tab can't act as the new person. It only refuses; it never decides who someone is.
- The local `active` mark is a second check.
- OrkaAuth sends a signed notice to `POST /auth/notice` as soon as a session ends or access is taken away. Chat checks the signature and refuses notices more than 5 minutes old; repeats do nothing. A session's end closes only that session's sockets; any other notice closes all of the person's. Browsers then pass the session check again or show the signed-out screen. A notice only closes sockets, so a lost one never lets a request through.
- Access that simply expires, or ends because a role or the app's trust in an org group is deleted, sends no notice: requests are refused at once, but an open socket can receive messages until it is 5 minutes old.
- Roles come only from exact groups: `OrkaChat-Owner`, `OrkaChat-Admin`; anyone else with access is a member. `OrkaChat-Dev` only opens the Developer docs (`/docs`), which admins and owners can open too; the server refuses everyone else.
- A pass session ends with the host app's session, on lost access, or after 12 hours. Sign out drops its cookie but does not sign out the host app.

- Only a group's owner can delete it, and only owners and admins can delete a channel, member or not. This erases it for everyone. In a direct chat a person can only clear their own view.
- Channel icons go only to people who can see the channel. The server accepts only PNG up to 128 x 128. They are the only responses a browser may cache (`private`).
- Only owners and admins create, edit or archive channels or read their rules. Others see only channels they fit or are in. Every channel admin or moderator action is saved in the same database batch as its `ADMIN_LOG` row, never with message text.
- Moderation needs membership of the channel, for admins too. Moderators add, remove, ban and mute people, delete any message and set who can post. Only owners and admins appoint moderators or act on moderators and other admins. Whether the target is an admin comes from the last people sync, so it can lag by 15 minutes.
- Admins read messages of chats they aren't in only through reports, which hold what the reporter's browser sent. The text of an encrypted message can't be checked, so a reporter could alter it; sender and time come from the server.
- An admin never sees a report that holds their own messages; owners see every report. In the log, only owners see who sent a closed report. Keep at least one active owner, ideally two, or such a report may reach nobody.
- From a report, admins can act without being in the chat, but only on its messages and their senders, never on themselves or the reporter. Only owners suspend owners and admins, or lift that.
- A suspended person fails the check on every request. Their sockets are closed, and access to chats' Drive folders is taken away.
- A block in a direct chat makes the server refuse sends, edits, reactions and encryption changes from both sides with the general `refused` error. Typing and online status stop too. Nothing sent to the blocked person names the block.
- The server refuses posts, edits and reactions from muted people, and posts and edits from ordinary members while only moderators can post.
- Every conversation request checks membership. A non-member gets the same "not found" as for a chat that does not exist.
- Opening a socket needs the same session check and OrkaChat's own origin. A socket older than 5 minutes is closed instead of being sent a message, so the browser must pass the session check again to get it.
- Inactive people are left out of live delivery, so their open sockets receive no messages.
- Anyone signed in can list the name and email of every active person.
- Limits: 32 KB per message body, and 10 sends at once then 1 per second per person across all chats. Starting a chat counts as a send.

### New devices
A person's first device is let in at once. Every later one stays locked: it can use unencrypted chats, but joins no encrypted one until it passes a fresh OrkaAuth code, then the PIN, an approval, or a fresh start. The code counts for 15 minutes. Only the other address skips the code.

| Way in | How |
|---|---|
| Recovery PIN | 10 wrong tries erase the PIN record for good. Any unlocked device can set a new PIN. |
| Approval | The new device shows a random 80-bit code that never reaches the server. Typing it on the old device encrypts the history key to the new one, so the server can neither read nor swap it. |
| Other address, same browser | An approval without the authenticator code. The locked page passes its code to `/link` on the other address by `postMessage`; both sides accept only addresses in `APP_URLS`, and `/link` only the window that opened it and the same person. An unlocked device there must sign, so a stolen session alone can't use it. For this, `/link` sends `cross-origin-opener-policy: unsafe-none` and `/` sends `same-origin-allow-popups`. |
| Start fresh | New history key, old backup deleted, all other devices locked. A device that unlocks again adds its old keys back. |

Setting a PIN, approving, removing a device, committing, and saving or reading backed-up keys must be signed by an unlocked device's key; a stolen session alone cannot do them.

### Removed devices
Removing a device locks it like a new one. It stays signed in and keeps what it already opened, but the next message to each chat first commits its removal. It still holds the history key, so only the server's signature check keeps it from newer backed-up keys: a removed device together with a leaked database could read them. Starting fresh changes the history key and closes that gap.

### Key changes and verification
- Each device remembers the keys it has seen for each person, from the server's list and from the encrypted group itself. A new key adds an alert to the chat and clears the verified mark. The first keys seen are trusted silently.
- The code is 30 digits per person (about 100 bits), from a SHA-512 hash of their user ID and device keys. Before showing it, the client checks that the group holds no device missing from the server's list.
- An extra device on someone's account appears in both people's codes, so the screen also shows the number of devices for each person to check.
- Alerts and verified marks live only on the device and are not backed up.

### OrkaAuth MFA gaps
Already there: every app token requires an authenticator code (TOTP), so nobody reaches OrkaChat without MFA. Step-up (`<portal>/stepup`, OrkaAuth GUIDE.md § 8) asks for a fresh code while signed in, "keep me signed in" devices included. The next access token then carries the code's time in its signed `amr` `totp` entry.

| Missing | Handling |
|---|---|
| Step-up returns only to the app's one registered home URL, and OrkaChat has two addresses | OrkaChat stays one registered app; OrkaAuth accepts a return to any of the app's redirect URI addresses |
| The proof is a time, not tied to a device or single use | OrkaChat accepts only a code time later than the device's own request and at most 5 minutes old, and uses each once |
| Step-up is a page redirect with no iframe flow described | The widget sends new devices to the full page |
| A code can be reused within its short window (known OrkaAuth limit) | Accepted; the PIN or an old device is still needed |
| An admin can reset someone's authenticator | MFA alone never unlocks history; the PIN or an old device is still needed |
| TOTP only, no passkeys | Accepted for now; codes can be phished |

## Secrets
- Worker secrets: `ORKAAUTH_PEOPLE_KEY` (OrkaAuth service key, `people:read`: reads the people list and org group names, and redeems passes), `ORKAAUTH_WEBHOOK_SECRET` (checks OrkaAuth's notices; without it every notice is refused), `DRIVE_KEY` (Drive service account key), `PIN_PEPPER` (changing it breaks every saved PIN). Never sent to a browser.
- Never logged or stored: message text or keys of encrypted chats, the PIN, one-time passes.
- Key backup: each epoch key is encrypted in the browser with the person's random history key. The history key is encrypted with a key made from the PIN by Argon2id plus a server-held value, released only while wrong guesses remain. A Durable Object counts guesses, so API callers cannot skip the limit. Someone with both its storage and the Worker secrets still could, so a PIN needs 12 characters or more; only the browser can check that length.

## Files in encrypted chats
- Each file has its own random AES-256-GCM key, bound to the file ID. Drive sees only the file ID as its name; the folder name holds the chat ID.
- The server enforces size (10 MB) and at most 10 files per message. It cannot check the type of an encrypted file: the sender's browser refuses other types, and the reader's browser hides them. Allowed: PDF, CSV, PNG, JPG, XLSX, DOC, DOCX.
- Downloads need membership and a message the person may see. The server sends only unnamed binary attachments. The browser picks the content type from the allowed list, never from the sender, so no file opens as a web page. The CSP allows `blob:` for images and frames only for previews.

## Files in unencrypted chats
- Files sit unencrypted, under their own names, in a second Drive folder per chat, shared only with the OrkaAuth emails of active members, as Editors. Turning encryption on ends that sharing; OrkaChat still gives members preview and download.
- Access follows joins, leaves, switches and email changes right away or within 15 minutes. A nightly check removes any other access from the folder, its files and subfolders.
- Limit: Google always lets an Editor of a Shared Drive file share that file; no setting turns this off per role. Such a share can last until the nightly check, and copies made meanwhile can't be taken back.
- Limit: the nightly check makes at most 40 Google requests per chat, so a folder with many wrong shares takes several nights to clear.
- Limit: sharing covers the whole folder, so a new member can open earlier files in Drive even in a chat without full history. OrkaChat itself still hides them.
- An email without a Google account gets preview and download only, and is tried again each night.
- Previewing Word and Excel files makes a short-lived PDF copy in the Shared Drive, which nobody else can see.
- A message can only carry files of its own kind: encrypted with encrypted, normal with normal.

## Tagged Drive files
- Admins list the folders and who can see each. The rules work like channel rules: no rules means everyone. Changes are saved in the same database batch as their `ADMIN_LOG` row.
- Search and cards check the reader on every request, and return only a file's ID, name, type and owner. Files outside the reader's folders get no answer, not even that they exist.
- OrkaChat's own Shared Drive can't be listed, and its files never appear. Shortcuts are left out, because they can point outside a listed folder.
- Limit: a person's own Google Drive access is not checked. Anyone a folder's rules allow can find the names, types and owners of everything in it.
- The card is not permission to open the file: Google checks that itself. The service account needs only Viewer on these folders.

### Shared Drive setup
1. In a Google Cloud project, enable the Google Drive API, create a service account and download a JSON key.
2. Create a Shared Drive named OrkaChat. Add the service account as Manager, then remove every other member.
3. In the Shared Drive's settings, allow people who aren't members to be added to files. Leave folder sharing to Managers only. If everyone's OrkaAuth email is in your Google organization, also block access from outside it: this limits what Editors can share.
4. Set the Worker variable `DRIVE_ID` (the last part of the Drive's address) and the secret `DRIVE_KEY` (the whole JSON key). For local use, put both in `.dev.vars`, the key on one line.

Without these, only uploads, downloads and tagging Drive files fail. The service account must stay Manager: lower roles can't delete files for good.

## Review of 2026-12-26
The server and encryption code was read in full. So were the screens that show or take in other people's text; the remaining screen files were only searched for unsafe HTML, links and scripts. All ten items of the OWASP Top 10 (2025) were gone through one at a time. No attack was tried on a running copy.

| Area | Result |
|---|---|
| Access control, request forgery | Every API address checked for who may use it: membership, role and start of history hold. Changes and sockets need OrkaChat's own origin, and the server never fetches an address a user gives it. Fixed: muted, blocked and read-only people could still upload a file, which in an unencrypted chat showed up in the shared Drive folder |
| Injection, page scripts | All SQL values are bound, search words and Drive searches cleaned, messages, names and reports shown as text, pasting takes plain text only, links go only to Google Drive and Docs, strict CSP. Fixed: anyone could write made-up lines into the server log through the sign-in address |
| Settings and headers | Every page and API answer has a strict CSP and safe headers. The public folder holds no secrets, and none were found in the code. The workers.dev and preview addresses are off. Fixed: static files lacked two headers, and once chat runs on https, the server now refuses to work with any http address in its settings. Production settings don't exist yet, so phase 26 checks them |
| Sign-in and sessions | PKCE, state and nonce checked, `__Host-` cookies. OrkaAuth's side was read too: tokens last 10 minutes, passes 60 seconds and one use, and every check looks up the live session, account and authenticator code. Fixed: an old tab could act as the next person signed in |
| Encryption | Only standard methods, used as intended: AES-256-GCM with a random nonce each time, Ed25519 signatures that name their purpose and chat, Argon2id for the PIN, and a separate key per file. Text and files go out unencrypted only if this device's own signed log says encryption is off. Fixed: the search index, which holds message text, stayed on the device after a suspension. Fixed: a member could mark others' devices as removed and lock them out of a chat |
| Widget pass | Works once, for 60 seconds, stored only as a hash; every page message is checked by origin and window |
| Outdated parts | npm: none known. OpenMLS: up to date with its advisories. `cargo audit` on the engine's 199 Rust packages found 4 flaws, none in a part chat uses, and 1 unmaintained build-time package. `libcrux-kem`: not in the built engine. `curve25519-dalek`: only on some Intel and AMD processors' own code, never in a browser build. `crypto-bigint`: leaks timing of secret P-256 keys, and chat has none. All come in through OpenMLS, so check again when it is updated, and before go-live |
| Error handling | Failed checks refuse access, and errors hide details. Fixed: a cut-off people list from OrkaAuth could remove people from groups and channels for good. The sync now keeps everyone, or all departments, roles and apps, if 5 or more and over half vanish at once, and logs it. Fixed: trouble at OrkaAuth signed people out, and an error could lose a renewed session |
| Integrity | Messages, key changes and encryption changes are signed, OrkaAuth's notices are signed and expire, and pages load code only from OrkaChat itself. Building the engine again from its source gave exactly the files that ship |
| Design and abuse | Checked how members, moderators and admins could misuse each feature. New devices, PIN guesses, blocking, bans and encryption changes hold up. Fixed: one person could flood the admins with reports, which hid newer ones; now 10 can be open per person. Fixed: an admin could see and close a report about themselves |
| Encryption info screen | Fixed: it left out edits, reactions, files, online status, alert settings, @ searches, reports, and that Google can read unencrypted files |

Open findings:

| Finding | Risk | Handling |
|---|---|---|
| A member can send a broken key change or history link, which the server can't check. It stops the chat, or hides its earlier messages from new members; nothing leaks. Together with a dishonest server, a false link could also show new members made-up earlier messages | Medium | Accepted; the server records which device sent a key change. The group owner or an admin can delete the chat |
| No limit on total storage per person (files, key changes, key packages), only on speed | Medium | One Cloudflare rate limit per IP, set at go-live, stops bursts only. The free plan has no usage alerts, so check the usage page weekly |
| Addresses open to anyone (`/health`, `/widget/pass`, `/auth/notice`) use up the free daily limit | Medium | Same |
| Nobody is alerted to problems, and failed sign-ins don't record who | Low | Accepted: sign-ins belong in OrkaAuth's log, bugs go through OrkaFeedback and OrkaSupport, and the admin log already covers moderators. Cloudflare's saved logs, turned on at go-live, catch what nobody would report |
| If over half of all people really lose access at once, the sync keeps them in chats and shared Drive folders. OrkaAuth still refuses them in OrkaChat itself | Low | Watch the log for "people sync kept" |
| Muted, blocked and read-only people stay Editors of an unencrypted chat's Drive folder, so they can still add or change files in Google Drive itself (not delete them) | Low | Accepted: they are still members, and removing them from the chat ends their access |
| Message keys change only when people or devices join or leave. In a chat where nobody does, one stolen key opens everything sent since the last change. The thief also needs the encrypted messages from the server | Low | Accepted: changing keys on a schedule adds work for every device and more that can go wrong |
| Made-up passes sent to `/widget/pass` count toward OrkaAuth's limit for real ones, 1200 a minute, so a flood can still block widget sign-in. It can't stop the people sync, since OrkaAuth migration `20270118000000_chat_pass_limit.sql` (tested locally with 1,450 made-up passes) | Low | Cloudflare rate limit at go-live |
| Every Orka app that shows chat loads OrkaChat's `widget.js`, which then runs as part of that app. Whoever controls OrkaChat's deployment could change what those apps do | Medium | Accepted: guard the Cloudflare account like OrkaAuth's, with two-factor for everyone on it |
| In an unencrypted chat, any member can change a sent file in Google Drive, and chat still shows it under the sender's name | Low | Accepted: shared editing is the point; Drive keeps the file's versions |
| A suspended person stays in the encrypted groups. The server refuses them everything, but keys don't change | Low | Remove them from the chats too if their device may be hostile |
| The signature for reading backed-up keys never expires and is sent in the address | Low | Accepted; it gives only encrypted keys, to a signed-in session |

## Rules
- Never write our own cryptography: OpenMLS, Web Crypto and a vetted Argon2id library only.
- Check membership on the server for every request, socket event and file.
- Leave out people who hide their status on the server, never in the client. The server itself still knows it.
- Refuse unencrypted content sent to an encrypted chat, on both client and server.
- Bind conversation ID, epoch, sender device and message ID to every encrypted message as authenticated data.
- Serve OrkaChat under a strict CSP: own scripts only, plus `wasm-unsafe-eval`; only `/widget` can be framed. Its `frame-ancestors` names the one host app that asked, if `WIDGET_ORIGINS` lists it; list apps by exact address, not whole domains.
- Check `event.origin` on every message between pages: the iframe accepts only that host app, the widget script only OrkaChat, the Aria panel only OrkaAria.
- Never load another app's script, OrkaAria's `widget.js` included: it could read decrypted messages. Aria runs in an iframe on its own address, which gets only the theme, the panel state and a one-time pass. `frame-src` allows `ARIA_URL` on `/` only.
- The Worker passes on `global.css` from `ORKA_CSS_URL`, so whoever can push to the `orka-css` repo or write to its R2 bucket can restyle OrkaChat. The CSP stops that CSS from loading or sending anything elsewhere; keep `style-src`, `img-src` and `font-src` free of other addresses, and the upload key limited to that one bucket.
