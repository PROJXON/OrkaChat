---
name: triage
description: Triage START.md into phases
disable-model-invocation: true
---

Triage START.md into phases. Write no code.

1. Read START.md and plans/README.md. Read only the phase READMEs and ref/ files the tasks touch.
2. Each task goes into the earliest Planned phase covering the same area. Never add to a phase that is In progress, Built or Done: make a new phase placed right after the last phase touching that area (after 05 → 05a), later only if it depends on a later phase. A new area with no related phase goes at the end. Put each open question under Open questions in the first phase it affects. Size each phase to one session of about PHASE_TOKENS: one layer or feature slice, ~20 files per 100k. Add phases instead of growing one.
   Order to minimize backtracking: build what other parts depend on first (e.g. data models before services before UI); group tasks that touch the same files or area into one phase; never plan a phase that reworks what an earlier phase built when the order could be swapped.
3. Archive START.md with Bash `cp` (never rewrite it) to `plans/requests/YYYY-MM-DD.md` (create the folder if missing; add `-2` etc. if taken). Point each phase's Requested line at its items there, then break them into Tasks.
   Never rename or renumber existing phases. A new phase between NN and the next goes in as NNa, NNb (phase-03a-<slug>); before phase 01 use 00a. New phases after the last get the next number.
4. Append decisions to ref/decisions.md as `YYYY-MM-DD: <decision> (<why>)`. Never rewrite old lines.
5. Update the table in plans/README.md (the only place Status and Depends on live). Clear START.md down to its two header lines.
6. Reply with one line per phase. Ask now only questions that change the phase order; the rest wait for their phase. Do not ask what ref/decisions.md already answers (Grep it by keyword).

Phase README (`plans/phase-NN-<slug>/README.md`). Add a section only when the phase needs it:

````md
# Phase NN: <name>
Goal: <one sentence>
Refs: <ref/file.md § Section heading, one per needed section, or none>
Requested: plans/requests/YYYY-MM-DD.md § <item numbers or headings>

## Open questions
- [ ] <question; omit section if none>

## Tasks
- [ ] <task> · files: <paths, if known> · done when: <one observable check>

## Resume point
<where work stopped, next step, decisions not to redo>
````
