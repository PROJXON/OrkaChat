# Encryption core
Date: 2026-12-25 · Phase: 05

## Why
Chats are encrypted by default, so devices need keys and working encryption before any chat screen exists.

## Gotchas
- Rebuilding the engine needs Rust and the exact `wasm-bindgen` version pinned in `engine/Cargo.toml`.
- An external commit is merged locally before the server accepts it, so a refused one means dropping the group, not clearing a pending commit.
- Checked end to end only with simulated browsers in Node; no real browser has run it yet.

## Follow-ups
- Rust was installed in the Linux machine's home folder to build the engine.
- The security header test expected the old script rule; browsers need `'wasm-unsafe-eval'` to run the engine.
