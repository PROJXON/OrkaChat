# Go-live preparation
Date: 2026-12-26 · Phase: 26

## Why
Get everything ready so OrkaChat can be deployed to Cloudflare's free plan by following one list of steps.

## Gotchas
- The free plan allows one rate limit per domain, matched on the path only, and has no usage alerts.
- Chat shows only in apps under its own parent domain, because its session cookie isn't sent across parent domains.
- Cloudflare's database history can't be cleared, so deleted OrkaHR messages stay restorable for 7 to 30 days.

## Follow-ups
- License: the MIT text didn't match the other Orka apps.
- Sync people button: newly added users took up to 15 minutes to appear.
- First sign-in failed with "can't check your sign-in" because the people key didn't exist in the live OrkaAuth. Its audit log (`external.auth_failed`) gives the reason; `invalid` means an unknown key.
- Widget in OrkaAuth said "signed out": its portal is on draipify.com but loaded the projxon.com address. draipify.com's DNS is at Hostinger, so `orkachat.draipify.com` is a Cloudflare custom hostname on projxon.com (CNAME to `chat-link.projxon.com`), not a Worker custom domain.
- Unlock from the other address: each address keeps its own keys, so people had to enter a PIN on both.
- Unencrypted start: a message couldn't be sent to someone who had never opened OrkaChat, and a locked browser blocked even unencrypted chats.
- The last two were not run or tested when this was written.
- Emoji and Markdown in the message box: emoji were only available as reactions, and a Markdown file could only be sent as raw text. Not run or typechecked when this was written.
