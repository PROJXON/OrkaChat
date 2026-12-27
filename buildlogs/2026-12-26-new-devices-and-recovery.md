# New devices and recovery
Date: 2026-12-26 · Phase: 09

## Why
People need their encrypted history on a new device, without anyone else being able to open it.

## Gotchas
- The engine must be rebuilt (`npm run engine:build`) before the pages load: they import its new Argon2id function.
- `PIN_PEPPER` must be set before the first PIN and never changed after.
- The return from OrkaAuth's code page needs OrkaAuth's migration `20270114000000`; without it the second address lands on My apps.
- Nothing was run or tested in this session.
