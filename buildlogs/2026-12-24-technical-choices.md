# Technical choices and security design
Date: 2026-12-24 · Phase: 01

## Why
Encryption is on by default, so delivery, keys and data models had to be settled before any code.

## Gotchas
- OpenMLS builds for browsers upstream but is not tested there; whether its audit covers that build is unconfirmed.
- Iframe key sharing comes from browser documentation, not a test on the real addresses.
- OrkaAuth step-up returns to one registered home URL per app; OrkaChat has two addresses.
