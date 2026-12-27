---
name: phase
description: Build phase N from plans/
argument-hint: "[phase-number]"
disable-model-invocation: true
---

Build phase $0, or mark it verified if the user says it passed.

## Build
1. Read the phase $0 README (`plans/phase-NN-*/README.md`, NN zero padded plus any letter, e.g. 03a; Resume point first). Read src/CLAUDE.md. For each Ref, Grep its section heading and read only that section. Read the Requested items only if a task is unclear. Read design/ only per CLAUDE.md.
2. If a phase in its plans/README.md "Depends on" is not Built or Done, say which and stop.
3. If the README has Open questions, ask them all in one message and stop. Keep the answers in context; they are written in the closing pass.
4. Build every task without stopping. The README's Tasks are the plan: no todo list, no plan mode. Ask only on real blockers (data loss, conflicting requirements).
5. While building, write only code. Do not touch plans/, design/, ref/ or buildlogs/. Track in context: tasks done, judgment calls, question answers, and design facts that changed.
6. Closing pass, once, after the last task. This is the save: no /save-context needed. If writing design/ or buildlogs/, first read .claude/skills/phase/closing.md. Each file edited once:
   - Phase README: only if it has a Resume point, clear it. Do not tick tasks.
   - plans/README.md: Status Built (awaiting verify), or Done if VERIFY=off.
   - INDEX.md: add, move or remove lines for folders and key files this phase changed (always, even if DESIGN_DOCS=off).
   - ref/decisions.md: append question answers and judgment calls worth keeping, as `YYYY-MM-DD: <decision> (<why>)`.
   - design/: if DESIGN_DOCS=on, only the files this phase made wrong. If the phase spanned sessions, include the facts listed in the Resume point.
   - buildlogs/: if BUILDLOGS=on, one log. Skip if the phase only made trivial changes.
   - If VERIFY=off, move the phase folder to plans/done/. If CLAUDE_COMMITS=on, commit once; never push.
7. Reply per REPLY_DETAIL and, if VERIFY=on, a Verify checkbox list of at most 5 items (if TESTS=off: at most 3 items, build/start plus a manual check, no commands beyond the start command). If CLAUDE_RUNS_COMMANDS=on, first run its automated checks yourself and fix failures; list only the manual checks.

After the closing pass, follow-up changes (fixes, extra iterations) are code only. On the first follow-up, tell the user once: run /save-context when done to update the docs.

## Out of room mid-build
If the session nears its limit before the closing pass, without being asked:
1. Phase README, one edit: tick finished tasks and answered questions, Resume point with where work stopped, the next step, question answers and judgment calls not to redo, and design facts changed so far. If the phase overran, move the remaining tasks into a new phase right after it, lettered per the triage skill (03 → 03a); never renumber.
2. plans/README.md row: Status In progress. Touch nothing else.
3. Reply with one line: `/clear`, then `/phase NN`.

## Verified
When the user confirms: if follow-up changes were made and not saved, first read .claude/skills/save-context/SKILL.md and do its steps. Then move the folder to plans/done/ and set the plans/README.md row to Done.
