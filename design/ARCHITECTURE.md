# Architecture

How the parts connect. The path-by-path map is INDEX.md.

## Stack
As in OrkaAria: a TypeScript Cloudflare Worker, a D1 database with SQL migrations, server-made HTML with plain browser scripts, and the OrkaOS design system. Live delivery runs through Durable Objects with hibernating WebSockets. OpenMLS, wrapped by a small Rust crate and compiled to WebAssembly, runs in the browser only.

## Overview
The full plan. Built so far: Worker API (page shell, sign-in, one-time pass, people sync, message API), conversation, user and PIN objects, Database, the OrkaAuth link, the chat client as a full page, and the widget script with its docked bar and conversation windows. In the client, one store owns the live connection, decryption and unread counts; the list and conversation parts only draw from it, and the page and the widget share them. The widget script owns the state, size and place of the bar and every window, and keeps the state (conversation ids only) in the host page's session storage; the iframe asks for changes and draws the layout it is sent. The iframe loads on every page of the host app and stays connected, hidden, while the bar is closed, so unread counts and alerts keep working; the script puts the count on the host's `data-chat-open` buttons (`data-chat-unread`) and in an `orka-chat-unread` event. OrkaAria, OrkaAuth, OrkaHR and OrkaVault load the script once their chat address is set (`CHAT_URL`, `VITE_CHAT_URL` in OrkaVault); steps for other apps are in `src/integration/GUIDE.md`. The bar and all windows share one iframe, clipped to their outlines so the host page stays clickable between them.
```mermaid
flowchart LR
  Host([Orka app page]) -->|loads script| Widget[widget script]
  Widget -->|opens iframe| Client[chat client]
  Client -->|iframe| Aria{{OrkaAria}}
  Client --> Crypto[OpenMLS WASM]
  Crypto --> Keys[("IndexedDB keys")]
  subgraph Server
    API --> Pin[PIN object]
    API[Worker API] --> Conv[conversation object]
    Conv -->|fan out| Inbox[user object]
    API --> DB[(Database)]
    Conv --> DB
  end
  Client -->|HTTPS| API
  Client <-->|one WebSocket| Inbox
  API --> Auth{{OrkaAuth}}
  API --> Drive{{Google Drive}}
```

## Live delivery
- One Durable Object per conversation orders everything in it, group membership changes included: it gives each send or delete the next number, saves, then fans out to active members. It accepts one MLS commit per epoch and refuses stale ones.
- One Durable Object per user holds that user's sockets, one per tab or device, so a client needs one socket however many chats it has. Sockets hibernate when idle. It also counts that user's sends for the rate limit, in memory.
- Sending is an HTTPS request with a client-made message ID. A retry with the same ID returns the first result, so nothing is sent twice.
- The database is the source of truth. A socket event is only a fast path and may be lost.
- Reconnect: exponential backoff with jitter. The client then reads the conversation list, and for each chat whose `last_seq` moved asks for everything after its last `change_seq`, in pages, and applies it in order. A gap in `change_seq` on a live socket triggers the same fetch. When the server closes a socket for the 5 minute sign-in check, the client reads the list only once, after reconnecting, and reloads who is online at most every 30 minutes. When a daily Cloudflare limit is reached (`limit_reached`), it says so and tries again every 30 minutes and after midnight UTC.
- Cloudflare's free plan limits calls per run. Delivery to more than 15 people, and work on more than 15 chats, is passed on in groups to other objects, each with its own allowance. Drive sharing changes 10 people per run and then calls itself again.
- Commits are ordered by epoch, apart from `seq`. Only the new epoch number is pushed; group members' devices then fetch the commits. A client that meets a message from an epoch it lacks, or whose send is refused, fetches the commits after its own epoch.
- Channels differ to stay fast at 1,000 people: joining and leaving are saved directly and told only to that person, the ratchet tree is sent only to a joining device, epoch records hold only the devices that changed, and devices spread their commit fetches over up to 10 seconds.
- Online: the user object counts a person as online while a socket answers. It checks every 5 minutes, and 10 seconds after a socket closes, so moving between pages doesn't flicker. A connection that drops without closing takes up to about 7 minutes to show. Changes go only to people with a direct chat with them.
- Typing goes to every other member and is never repeated or caught up. Read receipts go only to the senders of the newly read messages, which keeps large channels cheap.
- Messages load 50 at a time, newest first. Backed-up and linked epoch keys are fetched only as far back as the messages on screen need.
- Tabs share one device. A browser lock lets one tab at a time change the group state or send.

## Addresses
Orka apps run on `*.projxon.com` and `*.draipify.com`. OrkaChat is one deployment answering on one address under each. The widget script opens the address that shares the host app's parent domain. Why: SECURITY.md, Device keys.
