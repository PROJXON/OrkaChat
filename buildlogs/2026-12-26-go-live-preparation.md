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
- @everyone and @org-group: only single people could be tagged. Not run or typechecked when this was written.
- Attach and Drive buttons moved into the message box toolbar, at the user's request.
- Chat bar inside other apps: on phones it covered their side panel's rail.
- Tables, side panel and phone text size: parts were cut off, squished, overlapping or oversized on phones in all five apps.
- Unsolved: the widget says "couldn't sign you in" in OrkaHR and OrkaAria, and doesn't work in OrkaVault. OrkaHR's `/api/chat/pass` answers 503, so OrkaAuth refuses the pass; its audit log should give the reason (`chat_access` or `rate_limit`). OrkaHR is already First party by migration. OrkaVault needs `VITE_CHAT_URL` and its address in `WIDGET_ORIGINS`.
- Widget "signed out" when OrkaAuth is opened at `127.0.0.1:3000`: that is another site than `localhost`, so the browser drops OrkaChat's cookie. Open it at `localhost:3000`.
- Phone navigation in all five apps: the side panel's rail took 72px of the width, the top bar was crowded, and pages didn't show their name.
- Long buttons, tags, tabs, detail lists and dialog footers ran off the screen on phones.
- Minimized chat and Aria widgets would have covered the bottom tabs, so host pages set `--orka-tabbar` and the widgets sit above it.
- OrkaHR's alerts opened under the Dashboard pane: a flex item keeps its z-index even when it isn't positioned. `isolation:isolate` on the work area keeps page layers below the top bar; also in OrkaAuth and OrkaVault.
- Phone header: without the side panel there was no branding, and the logo alone didn't say which app it was.
- Minimized chat on phones: the bar took too much room, so it is a round icon like Aria's.
- Status picker: the hide-my-status setting was hard to find in Settings, and people couldn't say they were busy or away. Migration `0022_status.sql` must run before the Worker is deployed, or chats don't load.
- Text still ran out of chips, tabs, menus, toasts and labels on phones, and touch targets were too small. Found by filling every CSS class with long text at 360px; OrkaHR, OrkaAuth, OrkaVault and OrkaAria screens were not looked at.
- The user reported that no app could sign in to OrkaChat after these changes. Cause not confirmed: the widget still signed in with a fake pass, and the pass refusal above was already unsolved.
- Still open: go screen by screen on a phone. The phone work was only viewed as mock pages with the real styles (headless Firefox), never in the running apps, and was not typechecked or tested when this was written.
- One `global.css` for all five apps: the same styles were kept as copies that had drifted, so a design change had to be made up to five times.
- Its shared phone and top bar rules end in `:not(_)`, which adds the weight of one tag, so they still beat each app's own CSS now that it loads later.
- R2's bucket-only keys don't work with Cloudflare's REST API, so the upload Action uses the S3 API.
- OrkaVault's Hybrid theme had light text on a light background: its old tokens lacked Hybrid's colors.
- Checked by comparing computed styles, old against new, in headless Firefox with generated markup. OrkaAuth's production build pulled the file from R2. No app's screens were looked at by Claude; OrkaVault couldn't be built in the VM. The old CSS is in each app's `css-backup-2026-12-27` folder (the user moved at least one to `ref/`).
