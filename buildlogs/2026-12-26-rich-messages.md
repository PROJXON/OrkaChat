# Rich messages
Date: 2026-12-26 · Phase: 15

## Why
Reactions, replies, mentions and edits had to work in every kind of chat, without the server reading them in encrypted ones.

## Gotchas
- A change to an old message can arrive before that part of the chat is loaded; it is kept but stays hidden until the pages above it load.
- An older page can bring reactions a client lacks even when its copy of the message is newer, so reactions merge separately from the text.
