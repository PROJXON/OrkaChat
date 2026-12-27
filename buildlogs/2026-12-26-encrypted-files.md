# File storage and encrypted files
Date: 2026-12-26 · Phase: 18

## Why
People need to send files in encrypted chats without Google or the server being able to read them.

## Gotchas
- Drive's simple multipart upload is documented for up to 5 MB, so uploads use the resumable kind.
- A retried upload gets a new file ID and key; the first copy expires unsent after a day.
- PDF previews rely on the browser's own viewer in a `blob:` frame. Not yet tried in a browser or against a real Drive.
