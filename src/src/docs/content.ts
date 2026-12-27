import { esc } from "../shell";

interface Section {
  id: string;
  title: string;
  body: string;
}

const code = (label: string, text: string): string =>
  `<figure class="codeblock"><figcaption><span>${esc(label)}</span><button type="button" class="ok-btn outlined sm" data-copy aria-label="Copy ${esc(label)}">Copy</button></figcaption>` +
  `<pre tabindex="0"><code>${esc(text)}</code></pre></figure>`;

const grid = (heads: readonly string[], rows: readonly (readonly string[])[]): string =>
  `<div class="ok-wrapx"><table class="ok-table ok-cards is-text"><thead><tr>${heads.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead>` +
  `<tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td data-label="${heads[i]}">${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;

export const sections = (chat: string): readonly Section[] => [
  {
    id: "overview",
    title: "Overview",
    body:
      "<p>Team chat opens in your app as a bar docked at the bottom right, with conversation windows beside it. Both are OrkaChat's own page in an iframe, so sign-in, keys and messages all stay in OrkaChat.</p>" +
      "<p>The script connects in the background, so the unread count and alerts work before the button is pressed. The bar and its windows stay open from page to page in the same tab. With Aria on the same page, the two make room for each other.</p>" +
      grid(
        ["Button", "What it does"],
        [
          ["Your app's Team chat button", "Opens the bar. Pressed again, it minimizes it."],
          ["The bar's title", "Minimizes the bar, or opens it again."],
          ["Close", "Hides the bar and its windows until the button is pressed again."],
        ],
      ),
  },
  {
    id: "set-up",
    title: "Set up",
    body:
      "<ol><li>Ask an OrkaChat developer to add your app's address to <code>WIDGET_ORIGINS</code> in OrkaChat, separated from the others by a space. Do this for each address the app runs on.</li>" +
      "<li>Add the script tag to every page, for signed-in users only.</li>" +
      "<li>Put <code>data-chat-open</code> on your Team chat button.</li>" +
      "<li>Allow OrkaChat in your security policy (Security policy section).</li>" +
      "<li>Add the pass route on your server (One-time pass section). The bar can't sign in without it.</li></ol>" +
      code("Script tag", `<script src="${chat}/widget.js" data-pass="/api/chat/pass" defer></script>`) +
      code("Button", '<button type="button" data-chat-open aria-label="Team chat">Team chat</button>') +
      "<p>Use the OrkaChat address under the same parent domain as your app. Otherwise the browser treats the iframe as another site, and it can't keep its keys.</p>" +
      "<p>The bar follows <code>data-theme</code> (<code>light</code> or <code>dark</code>) and <code>data-mode</code> (<code>hybrid</code>) on your <code>&lt;html&gt;</code> tag, and changes with them.</p>",
  },
  {
    id: "one-time-pass",
    title: "One-time pass",
    body:
      "<p>Your server vouches for its signed-in user with a one-time pass from OrkaAuth. This is the only way the bar signs in. Add one <code>POST</code> route that checks your app's own session, refuses requests from other sites, and asks OrkaAuth for the pass with the user's own access token:</p>" +
      code(
        "Pass route on your server",
        'const res = await fetch(`${ORKAAUTH_ADMIN_API}/session/chat-pass`, {\n  method: "POST",\n  headers: { authorization: `Bearer ${user.accessToken}` },\n});\nif (!res.ok) return Response.json({ error: "chat_unavailable" }, { status: 503 });\nreturn Response.json({ pass: (await res.json()).pass });',
      ) +
      "<p>Name the route in <code>data-pass</code> on the script tag. If it needs a header of its own, such as a CSRF token, or is on another address, add the tag from JavaScript and set <code>getPass</code> on it instead:</p>" +
      code(
        "Pass from your own code",
        `const tag = document.createElement("script");\ntag.src = "${chat}/widget.js";\ntag.getPass = async () => (await api.post("/chat-pass")).data.pass;\ndocument.head.append(tag);`,
      ) +
      "<p>Your app must be marked First party in OrkaAuth, and the person needs an OrkaChat role. A pass works once, within 60 seconds. Never log or store it.</p>",
  },
  {
    id: "security-policy",
    title: "Security policy",
    body:
      "<p>If your app sends a <code>Content-Security-Policy</code> header, add OrkaChat's address to these two parts. If it uses nonces, put the nonce on the script tag too.</p>" +
      code("Content-Security-Policy", `script-src 'self' ${chat}; frame-src ${chat}`) +
      "<p>The script runs inside your page, so only load it from OrkaChat's own address. OrkaChat refuses to be framed by any address that isn't in <code>WIDGET_ORIGINS</code>.</p>",
  },
  {
    id: "unread-badge",
    title: "Unread badge",
    body:
      "<p>The script keeps the unread count on your button as <code>data-chat-unread</code>. It is removed at zero and shows <code>99+</code> at most, so CSS is enough:</p>" +
      code("Badge with CSS", "[data-chat-open] { position: relative; }\n[data-chat-unread]::before { content: attr(data-chat-unread); position: absolute; top: 3px; right: 3px; }") +
      "<p>To draw your own badge, or to put the count in the button's label, listen for it:</p>" +
      code("Badge from JavaScript", 'document.addEventListener("orka-chat-unread", (e) => showBadge(e.detail.count));'),
  },
  {
    id: "events",
    title: "Events and sign-out",
    body:
      "<p>All events are sent on <code>document</code>.</p>" +
      grid(
        ["Event", "Sent by", "What it means"],
        [
          ["<code>orka-chat-unread</code>", "OrkaChat", "The unread count changed. <code>detail.count</code> is the full number."],
          ["<code>orka-chat-close</code>", "Your app", "Close the chat and clear its session."],
          ["<code>orka-chat-start</code>", "Your app", "Start the chat again for the next user."],
        ],
      ) +
      "<p>If signing in or out doesn't reload the page, send the last two yourself:</p>" +
      code("After signing out", 'document.dispatchEvent(new Event("orka-chat-close"));') +
      code("After signing in", 'document.dispatchEvent(new Event("orka-chat-start"));') +
      "<p>The chat's session also ends when the user's session in your app ends, when they lose access, or after 12 hours.</p>",
  },
  {
    id: "example",
    title: "Example app",
    body:
      "<p>OrkaChat's code has a one-page app with no dependencies in <code>integration/example/</code>. It has no sign-in of its own, so the bar opens and says it couldn't sign you in. Use it to check the button, the bar and <code>WIDGET_ORIGINS</code>.</p>" +
      "<ol><li>Add <code>http://localhost:4101</code> to <code>WIDGET_ORIGINS</code> in OrkaChat's <code>.dev.vars</code>.</li>" +
      "<li>Start OrkaChat, then run <code>node server.js</code> in <code>integration/example/</code>.</li>" +
      "<li>Open <code>http://localhost:4101</code> and press Team chat. Use <code>localhost</code>, not <code>127.0.0.1</code>.</li></ol>" +
      "<p>Set <code>CHAT_URL</code> to point the example at another OrkaChat.</p>",
  },
  {
    id: "troubleshooting",
    title: "Troubleshooting",
    body: grid(
      ["What you see", "What to check"],
      [
        ["Nothing happens when the button is pressed", "The script was blocked or didn't load: check <code>script-src</code>, and that the button has <code>data-chat-open</code>."],
        ["The bar is empty or blocked", "Add OrkaChat's address to your <code>frame-src</code>."],
        ["\"This site can't show OrkaChat.\"", "Your app's exact address, including the port, must be in <code>WIDGET_ORIGINS</code>."],
        ["The bar can't sign in", "Check that the pass route answers 200, your app is marked First party, and the person has an OrkaChat role."],
      ],
    ),
  },
];
