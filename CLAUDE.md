# CLAUDE.md

Code `src/` · Design `design/` · Plan `plans/` · Reference `ref/` · History `buildlogs/`.

@FLAGS.md
@INDEX.md

## Workflow
- New session with no command, and the request is about the build: read plans/README.md and the current phase's Resume point.

## Context rules
- Grep first, then Read only the matching range. Read each file once per session; never re-read to check an edit.
- No exploring (repo-wide ls, tree, find): INDEX.md, the task's files and Grep say where to look. Check INDEX.md before adding a helper or folder.
- Web search or fetch only when the task cannot proceed without it.
- design/ (skip if DESIGN_DOCS=off): read only the needed section, only when a task changes that area or you are unsure. ARCHITECTURE: new module, entry point or cross-layer call. DATAFLOW: models, stores, integrations. SECURITY: auth, permissions, input, secrets. UI/UX: shared components, screens, flows.
- CLAUDE_RUNS_COMMANDS=on: quiet flags; after a change run only the narrowest check (typecheck or the one test file); full suite once at the end.
- ref/: the user's context files (spec, notes, docs, samples). Read only what a task, Ref or the user points to. ref/decisions.md: Grep by keyword, never read whole.
- Pasted errors: name the failing line before fixing.
- buildlogs/ and plans/done/: only when the user asks.

## Rules
- REPLY_DETAIL is a hard length cap on every reply, including answers and advice. It overrides any default to explain. No headers, no reasons why, no restating the request or what was left unchanged.
  - none: only questions, blockers and the Verify list, else "Done."
  - minimal: at most 6 lines, each under 15 words: one bullet per change, judgment calls, next step.
  - normal: at most 15 lines; adds a short why per change.
  - detailed: a walkthrough of each change.
  - Below detailed, never recap code or diffs.
  - The cap counts every line, code blocks included. When asked for one thing (a message, a snippet, an answer), reply with only that: no preamble, side notes, tips or offers.
- NARRATION=off: no text between tool calls; text only in the final reply or a question.
- Edits: change existing files with Edit, old_string the shortest unique snippet. Write only new files, never over an existing one.
- TESTS=off: no testing advice or test commands anywhere; the Verify list is the only check.
- YAGNI: build only what the current task needs. No speculative abstractions, options, config or docs.
- Docs record what code and git cannot. Never restate the code.
- Docs once per phase: while building or making follow-up changes, edit no file in plans/, design/, ref/, buildlogs/ or INDEX.md. The /phase closing pass saves a build; /save-context saves follow-ups. Exception: near the session limit mid-build, follow "Out of room mid-build" in .claude/skills/phase/SKILL.md without being asked.

## Compact instructions
Keep: current phase and task, tasks done, files changed this session, unresolved errors, decisions made, question answers, judgment calls, design facts changed (all pending the closing pass), follow-up changes not yet saved. Drop: file contents already written, resolved errors.
