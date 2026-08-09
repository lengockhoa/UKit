---
name: project-learning
description: Use after completing non-trivial work in a project, when a repeated coding pattern (naming, structure, framework usage) was observed across multiple files or multiple sessions, to propose it as a project convention for human approval. Never auto-applies a convention.
---

# Project Learning

Detecting a project's own conventions is a judgment call, not something a deterministic script can do — it needs a live agent reading real code. This skill turns that judgment into a proposal, never a silent change.

## When to use

After finishing a task, if either is true:

- The same non-obvious pattern was seen in 2+ places in existing code you read (e.g. every form field uses `ControlInput`, never a raw `<input>`).
- The human corrected your output in a way that would recur (e.g. you wrote `form`, they renamed it to `workingObj` — this is exactly Example 3 in the maintainer's own global `CLAUDE.md` Surgical Changes section).

One-off patterns are not conventions. Skip this for anything seen only once.

## What NOT to do

Never write directly into `conventions`, and never mention this to the human as if it's already decided. Always propose through Task 10's storage path — call `proposePatternCandidate(projectRoot, projectId, candidate)` from `src/core/memory/store.js` (or, from a plain conversation, tell the human to check `ukit memory list --pending`). Phrase the candidate as one falsifiable sentence:

- Good: "Use `ControlInput` from `src/components/` instead of raw `<input>` for form fields."
- Bad: "This project seems to like custom inputs."

## Human approval loop

The human reviews pending candidates with `ukit memory list --pending` and decides with `ukit memory approve <id>` or `ukit memory reject <id>`. Until approved, a candidate has zero effect on any future session — no session reads a `pending` candidate as if it were an established convention.

## Scope

Project-local only for v2.0. Do not write to `user.preferences`/`user.rules` (global, cross-project) — that scope is deferred to a later plan.
