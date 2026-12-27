# OrkaChat

Internal team chat for the Orka apps: end-to-end encrypted by default, as a full page and as a widget inside every other app.

**[Overview](#overview)** · **[Architecture](#architecture)** · **[Setup](#setup)** · **[Configuration](#configuration)** · **[Connect an app](#connect-an-app)** · **[Security](#security)** · **[Deployment](#deployment)**

---

## Overview

| Feature | What it does |
|---|---|
| Chats | Direct messages, groups of up to 50 people, channels of up to 1,000 with join rules and moderators |
| Encryption | On by default. It can be turned off per chat, and every change is signed and shown in the chat |
| Messages | Formatting, replies, edits, reactions, mentions, search |
| Files | Up to 10 MB each, stored in a Google Shared Drive. Drive files can be tagged with @ |
| Live status | Online, typing, read receipts, alerts, Do not disturb |
| Safety | Blocking, reports, suspensions, admin log |
| Widget | A docked bar and conversation windows inside OrkaAria, OrkaAuth, OrkaHR and OrkaVault |

People and roles come from OrkaAuth:

| Group | Can |
|---|---|
| Anyone with access to OrkaChat | Use chat |
| `OrkaChat-Admin` | Also manage channels, Drive folders and reports |
| `OrkaChat-Owner` | Also act on admins and see every report |
| `OrkaChat-Dev` | Also open the Developer docs at `/docs` |

### Where things are

| Folder | Holds |
|---|---|
| [`src/src`](../src/src) | Server: sign-in, API, Durable Objects, page frame |
| [`src/public`](../src/public) | Browser code: chat screens, widget, encryption |
| [`src/engine`](../src/engine) | Rust wrapper around OpenMLS |
| [`src/migrations`](../src/migrations) | Database schema |
| [`src/integration`](../src/integration) | Guide and example for adding chat to an app |
| [`design`](../design) | Architecture, data flow, security, UI and UX |
| [`plans`](../plans/README.md) | Phases and their status |

[INDEX.md](../INDEX.md) says what each file does.

## Architecture

A TypeScript Cloudflare Worker with a D1 database. Durable Objects order the messages and hold the live connections. Encryption runs only in the browser, using OpenMLS compiled to WebAssembly.

```mermaid
flowchart LR
  Host([Orka app page]) -->|loads script| Widget[widget script]
  Widget -->|opens iframe| Client[chat client]
  Client --> Crypto[OpenMLS WASM]
  Crypto --> Keys[("IndexedDB keys")]
  subgraph Cloudflare
    API[Worker API] --> Conv[conversation object]
    API --> Pin[PIN object]
    Conv -->|fan out| Inbox[user object]
    API --> DB[(D1 database)]
    Conv --> DB
  end
  Client -->|HTTPS| API
  Client <-->|WebSocket| Inbox
  API --> Auth{{OrkaAuth}}
  API --> Drive{{Google Drive}}
```

- **Conversation object**: one per chat. It numbers each message, saves it, then sends it to the members.
- **User object**: one per person. It holds their open connections and knows whether they are online.
- **PIN object**: counts wrong recovery PIN guesses.
- **Database**: the source of truth. A lost live event is caught up from it.

More: [ARCHITECTURE.md](../design/ARCHITECTURE.md), [DATAFLOW.md](../design/DATAFLOW.md).

## Setup

You need Node.js with npm, and OrkaAuth running locally: its Supabase stack, its functions (`npx supabase functions serve`) and its portal. See the OrkaAuth repository.

**1. Register OrkaChat in your local OrkaAuth**, at http://127.0.0.1:3000:

- Under Admin → Apps, create an app with the slug `orkachat`, home URL `http://localhost:8789/` and redirect URI `http://localhost:8789/auth/callback`. Mark it First party and Active, then copy its OAuth client ID.
- Under Admin → Integrations, create a service key with the scope `people:read`. It is shown once.
- Give yourself a role in OrkaChat. Use `OrkaChat-Owner` to see everything.

**2. Install the packages:**

```sh
cd src
npm install --no-bin-links
```

**3. Create `src/.dev.vars`.** Never commit it.

```ini
ORKAAUTH_ISSUER=http://127.0.0.1:54421/auth/v1
ORKAAUTH_PORTAL_URL=http://127.0.0.1:3000
ORKAAUTH_PEOPLE_KEY=<service key from step 1>
APP_CLIENT_ID=<OAuth client ID from step 1>
APP_URLS=http://localhost:8789/
PIN_PEPPER=<at least 32 random characters>
```

**4. Create the database and start:**

```sh
npm run db:migrate:local
npm run dev
```

Open http://localhost:8789 and sign in. Use `localhost`, not `127.0.0.1`.

### Commands

Run these in `src/`.

| Command | Does |
|---|---|
| `npm run dev` | Runs OrkaChat on port 8789 |
| `npm run db:migrate:local` | Applies new migrations to the local database |
| `npm run typecheck` | Checks the types |
| `npm test` | Runs the tests |
| `npm run engine:build` | Rebuilds the encryption engine. Needs Rust with the `wasm32-unknown-unknown` target and `wasm-bindgen` 0.2.130. Only for changes in `engine/` |

## Configuration

Locally, every setting goes in `src/.dev.vars`. When deployed, secrets are Worker secrets and the rest are Worker variables.

| Setting | Required | Secret | What it is |
|---|---|---|---|
| `ORKAAUTH_ISSUER` | Yes | No | OrkaAuth's issuer, ending in `/auth/v1` |
| `ORKAAUTH_PORTAL_URL` | Yes | No | Address of OrkaAuth's portal |
| `ORKAAUTH_PEOPLE_KEY` | Yes | **Yes** | OrkaAuth service key with the scope `people:read` |
| `APP_CLIENT_ID` | Yes | No | OrkaChat's OAuth client ID |
| `APP_URLS` | Yes | No | OrkaChat's own addresses, each ending in `/`, separated by spaces |
| `PIN_PEPPER` | For recovery PINs | **Yes** | At least 32 random characters. Changing it breaks every saved PIN |
| `ORKAAUTH_WEBHOOK_SECRET` | For instant sign-out | **Yes** | Checks OrkaAuth's notices. OrkaAuth sends them only to public https addresses, so leave it out locally |
| `WIDGET_ORIGINS` | For the widget | No | Exact addresses of the apps that may show chat, separated by spaces |
| `ARIA_URL` | For the Aria panel | No | OrkaAria's address |
| `DRIVE_ID` | For files | No | ID of OrkaChat's Shared Drive |
| `DRIVE_KEY` | For files | **Yes** | The Drive service account's whole JSON key, on one line |

Without the two Drive settings, only files and Drive tagging fail. To create them, follow [Shared Drive setup](../design/SECURITY.md#shared-drive-setup).

Once `APP_URLS` uses https, every other address must too, or OrkaChat refuses to run.

## Connect an app

1. Add the app's exact address to `WIDGET_ORIGINS`.
2. In the app, load the script for signed-in users and mark a button:

   ```html
   <script src="https://chat.example.com/widget.js" data-pass="/api/chat/pass" defer></script>
   <button type="button" data-chat-open aria-label="Team chat">Team chat</button>
   ```

3. Add the `/api/chat/pass` route on the app's server. It gets a one-time pass from OrkaAuth.

The [integration guide](../src/integration/GUIDE.md) has the route's code, the Content-Security-Policy, the unread count and troubleshooting. OrkaAria, OrkaAuth and OrkaHR already have all this: set `CHAT_URL` in them, or `VITE_CHAT_URL` in OrkaVault.

## Security

- **Encryption**: MLS (RFC 9420) through OpenMLS. Message text and files are encrypted in the browser, and the server stores only the encrypted form.
- **What the server still sees** in encrypted chats: who is in a chat, who sent something and when, its size, and tagged Drive files.
- **Unencrypted chats**: the server can read messages and files, and Google can read the files.
- **Sign-in**: OrkaAuth, always with an authenticator code. Every request checks that the session is still alive.
- **New devices** stay locked until the person enters their recovery PIN, approves from another device or starts fresh.
- **Limit**: the server also delivers the code that encrypts. Encryption protects against a leaked database or a curious admin, not against a malicious release, so guard who can deploy.

Rules for every change:

- Never write our own cryptography.
- Check membership on the server for every request, live event and file.
- Never log message text, keys, PINs or passes.
- Never load another app's script in OrkaChat.

Read [SECURITY.md](../design/SECURITY.md) before changing sign-in, permissions, encryption or files. It also lists the known open findings.

## Deployment

OrkaChat is not live yet. The full go-live list is in the [plans](../plans/README.md), under Go live on Cloudflare. It runs on Cloudflare Workers' free plan.

Run these in `src/`:

1. Create the database, then put its ID in `wrangler.jsonc` as `database_id`:

   ```sh
   node node_modules/wrangler/bin/wrangler.js d1 create orkachat
   ```

2. Add OrkaChat's address as a custom domain of the Worker. The `workers.dev` address is turned off.
3. Set the variables in Cloudflare, and each secret with the command below. Use new secrets, never the ones from `.dev.vars`.

   ```sh
   node node_modules/wrangler/bin/wrangler.js secret put PIN_PEPPER
   ```

4. In the live OrkaAuth, register the address and `<address>/auth/callback`. Set the webhook to `<address>/auth/notice`.
5. Apply the migrations, then deploy:

   ```sh
   npm run db:migrate:remote
   npm run deploy
   ```

For each later release, repeat step 5.
