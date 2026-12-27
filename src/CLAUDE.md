# src

<!-- Loads only when Claude reads a file in src/. -->

- Match the surrounding code. No new folder, dependency or abstraction unless the current task needs it.
- Keep files under ~300 lines; split by responsibility so reads and edits stay small.
- TESTS=on: tests for new logic sit next to the code. Off: write and run none.
- CODE_COMMENTS=off: none, except tool directives (lint/type pragmas, license headers). On: only a non-obvious why.
- Frontend: use the OrkaOS tokens in public/tokens.css and the parts OrkaAria already has (`/media/sf_PortableGit/OrkaAria/src/public/app.css`, `src/shell.ts`); never invent a color, control or icon they have.
<!-- Add project code rules above, one line each: layering, auth, error handling. -->

## Commands
- Install: npm install --no-bin-links
- Typecheck: npm run typecheck
- One test file: npm test -- <path>
- Local database: npm run db:migrate:local
- Run: npm run dev (http://localhost:8789)

