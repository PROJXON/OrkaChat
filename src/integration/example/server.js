import { createServer } from "node:http";

const chat = new URL(process.env.CHAT_URL ?? "http://localhost:8789").origin;

const page = `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Team chat example</title>
<style nonce="example">
[data-chat-open]{position:relative;padding:12px 24px;}
[data-chat-unread]::before{content:attr(data-chat-unread);position:absolute;top:3px;right:3px;}
</style>
<script src="${chat}/widget.js" defer></script>
</head>
<body>
<h1>Example app</h1>
<button type="button" data-chat-open>Team chat</button>
</body>
</html>`;

createServer((_req, res) => {
  res.writeHead(200, {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": `default-src 'none'; style-src 'nonce-example'; script-src ${chat}; frame-src ${chat}`,
  });
  res.end(page);
}).listen(4101, () => console.log("http://localhost:4101"));
