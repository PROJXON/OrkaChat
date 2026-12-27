---
name: save-context
description: Update docs for follow-up changes made after a phase was built
disable-model-invocation: true
---

Update the docs for follow-up changes (fixes, extra iterations) made after the latest phase's closing pass. Not needed after a plain /phase build: its closing pass already saved.

Scope: only the follow-up changes in this session's context. If there are none, reply "Nothing to save" and stop.
If writing design/ or buildlogs/, first read .claude/skills/phase/closing.md.

Each file edited once:
1. INDEX.md: add, move or remove lines for folders and key files the follow-ups changed.
2. ref/decisions.md: append judgment calls worth keeping, as `YYYY-MM-DD: <decision> (<why>)`.
3. design/: if DESIGN_DOCS=on, only the files the follow-ups made wrong.
4. buildlogs/: if BUILDLOGS=on, append a `## Follow-ups` section (or add to it) in that phase's log: why each change was needed, one line each, not what the diff shows. Create the log only if none exists.
5. If CLAUDE_COMMITS=on, commit once; never push.
6. Reply with one line, plus, if VERIFY=on, Verify checks for the follow-ups, at most 5 (if TESTS=off: at most 3 items, no commands beyond the start command; if CLAUDE_RUNS_COMMANDS=on, run the automated ones yourself first).
