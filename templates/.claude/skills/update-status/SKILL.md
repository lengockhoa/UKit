---
name: update-status
description: Use near the end of a meaningful session or explicit handoff/status request to update docs/STATUS.md with compact current state, verification, blockers, and next candidates. Skip trivial/no-state-change tasks.
---

# Update Status

## Purpose

Keep `docs/STATUS.md` useful as a compact living state document for future AI sessions.

This skill should run when:
- the user explicitly asks to update status / handoff / wrap up
- meaningful source/docs/tests/package state changed
- a task is paused, blocked, completed, or has a new verified next action
- a bug root cause, verification result, or durable blocker was discovered

Do **not** run for trivial typo-only edits, pure Q&A, or exploration with no durable finding.

## Hard Guardrails

- End users should not need to know this skill name.
- Do not ask users to run a `update-status` command. The human workflow remains `ukit install` + natural language.
- Keep `docs/STATUS.md` compact. It is not `docs/WORKLOG.md` and not a raw session transcript.
- Keep `docs/TASKS.md` compact when the completed/active work is related to queued tasks; this queue is local working state and should stay gitignored.
- Source code and tests are truth. If status/tasks conflict with source, update the docs to match source or mark uncertainty.
- Do not invent verification. Record only commands actually run and their outcome.
- Preserve user edits and rewrite the smallest relevant section.

## Update Decision

Before editing, ask internally:

1. Did project state actually change?
2. Is any work still active/blocked?
3. Was a root cause, decision, blocker, or next action confirmed?
4. What verification ran?
5. Will future sessions be faster if this is recorded?
6. Did any `docs/TASKS.md` queued task become done, duplicate, stale, or blocked?

If all answers are no, skip the update and mention that no status change was needed.

## Freshness Fields

When updating meaningful state, update the header:

```md
## Freshness

- Last meaningful update: YYYY-MM-DD HH:mm
- Updated by: Claude / Codex / OpenCode / human
- Status confidence: high / medium / low
- Stale after: 72h
```

Confidence guide:
- `high`: implementation/fix verified by targeted tests or stronger
- `medium`: state changed but verification was partial or docs-only
- `low`: investigation/hypothesis only, blocked, or stale recovery

## Section Rules

- `Snapshot`: only current focus, health, branch/state, release/version.
- `Active Work`: only live unfinished work.
- `Current Debug Threads`: compact bug state; detailed context should link to future `docs/context/<slug>.md` files when available.
- `Decisions Pending`: unresolved choices only.
- `Next Candidates`: max 3-5 actionable candidates.
- `Recently Completed`: max 10 compact lines; detailed session history belongs in `docs/WORKLOG.md`.

## What to Record

Prefer concrete bullets:

- files changed or likely involved
- verification commands and pass/fail/blocked result
- current blocker
- next action that can be started immediately
- uncertainty labels (`unknown`, `unverified`, `suspected`) when needed

Avoid:

- raw command output
- every file opened/read
- speculative TODO spam
- duplicate history already better suited for WORKLOG
- global roadmap changes caused by a concrete one-file task

## Future Context Note

Do not create task-scoped `CONTEXT.md` by default unless the project already has that convention. If detailed bug/feature context is needed, note it as a v1.2 candidate or link to an existing `docs/context/<slug>.md` file.

## TASKS.md Cleanup

When the session touched queued work or the user asks to clean/dọn tasks:

- Read `docs/TASKS.md` if it exists; do not create noisy task entries just to summarize the session.
- Auto-remove exact duplicate tasks.
- Auto-prune `Done Recently` to max 10 compact lines.
- Remove a task from active sections only after all are true: it is done, verification is recorded, and completion is summarized in `docs/WORKLOG.md` or `Done Recently`.
- Move stale, vague, or blocked tasks to `Deferred / Needs Human Review` instead of deleting uncertain human intent.
- Do not delete non-completed human-authored tasks unless the user explicitly asked for cleanup and the task is clearly obsolete or duplicated.
- Report the cleanup in one compact line: removed duplicates, moved deferred, pruned done, or no safe cleanup.
