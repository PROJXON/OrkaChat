# Adding team chat to an app

Team chat opens as a bar docked at the bottom right, with conversation windows beside it. Both are OrkaChat's own page in an iframe: sign-in, keys and messages all stay in OrkaChat.

Replace `https://chat.example.com` with OrkaChat's address under the same parent domain as the app, so the iframe is never cross-site.

## Steps

1. **In OrkaChat**, add the app's address to `WIDGET_ORIGINS` (`.dev.vars` locally, a Worker variable when deployed). List exact addresses, separated by a space:

   ```
   WIDGET_ORIGINS="https://hr.example.com https://vault.example.com"
   ```

2. **In the app**, load the script on every page, for signed-in users only:

   ```html
   <script src="https://chat.example.com/widget.js" data-pass="/api/chat/pass" defer></script>
   ```

3. Mark the app's Team chat button:

   ```html
   <button type="button" data-chat-open aria-label="Team chat">Team chat</button>
   ```

4. If the app sends a `Content-Security-Policy`, allow OrkaChat in it. With nonces, put the nonce on the script tag too.

   ```
   script-src 'self' https://chat.example.com; frame-src https://chat.example.com
   ```

5. Add the `data-pass` route on the app's server. It gets a one-time pass, which is the only way the widget signs in. The route must check the app's own session and refuse requests from other sites.

   ```js
   const res = await fetch(`${ORKAAUTH_ADMIN_API}/session/chat-pass`, {
     method: "POST",
     headers: { authorization: `Bearer ${user.accessToken}` },
   });
   if (!res.ok) return Response.json({ error: "chat_unavailable" }, { status: 503 });
   return Response.json({ pass: (await res.json()).pass });
   ```

   The app must be marked First party in OrkaAuth, and the person needs an OrkaChat role. A pass works once, within 60 seconds: never log or store it.

   If the route needs a header of its own, such as a CSRF token, or is on another address, add the script tag from JavaScript and set `getPass` on it instead of `data-pass`:

   ```js
   tag.getPass = async () => (await api.post("/chat-pass")).data.pass;
   ```

6. Show the unread count. The script keeps it on the button as `data-chat-unread` (removed at zero, `99+` at most), so CSS is enough:

   ```css
   [data-chat-open] { position: relative; }
   [data-chat-unread]::before { content: attr(data-chat-unread); position: absolute; top: 3px; right: 3px; }
   ```

   If the app draws its own badge, or to put the count in the button's label, listen for it:

   ```js
   document.addEventListener("orka-chat-unread", (e) => showBadge(e.detail.count));
   ```

7. If signing in or out doesn't reload the page, send these. The first closes the chat and clears its session. The second starts it again for the next user:

   ```js
   document.dispatchEvent(new Event("orka-chat-close"));
   document.dispatchEvent(new Event("orka-chat-start"));
   ```

## What you get

- The script connects in the background, so the unread count and alerts work before the button is pressed.
- Pressing the button opens the bar, and pressing it again minimizes it. The bar and its windows stay open from page to page in the same tab.
- With Aria on the same page, the two make room for each other.
- The widget follows `data-theme` and `data-mode` on the app's `<html>` tag.

## Try it

`example/` is a one-page app with no dependencies. It has no sign-in of its own, so it can't give a pass: the bar opens and says it couldn't sign you in. Use it to check the button, the bar and `WIDGET_ORIGINS`.

1. Add `http://localhost:4101` to `WIDGET_ORIGINS` in OrkaChat's `.dev.vars`.
2. Start OrkaChat, then run `node server.js` in `example/`.
3. Open http://localhost:4101 and press Team chat. Use `localhost`, not `127.0.0.1`.

Set `CHAT_URL` to point the example at another OrkaChat.

## Troubleshooting

| Problem | Check |
|---|---|
| Nothing happens when the button is pressed | `script-src`, and that the button has `data-chat-open` |
| "This site can't show OrkaChat." | The app's exact address is in `WIDGET_ORIGINS` |
| The bar can't sign in | The pass route answers 200, the app is First party, the person has an OrkaChat role |
