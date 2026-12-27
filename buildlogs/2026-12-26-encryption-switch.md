# Encryption switch
Date: 2026-12-26 · Phase: 14

## Why
Some chats need features only an unencrypted chat can have, but the server must not be able to turn encryption off by itself.

## Gotchas
- The lock shows the device's own signed log, so it can differ from the server's `encrypted` value; sending is blocked until they agree.
- A brand new channel member only gets messages after a key commit, even while encryption is off, so keys are still tended then.
