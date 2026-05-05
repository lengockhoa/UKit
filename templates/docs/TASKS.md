# AI Task Queue — {{project.name}}

> Local AI task queue.
> Use this for work the human wants an AI/agent to pick up later.
> Keep tasks actionable; source code, tests, and project docs remain ground truth.

## How to Use

- Human or AI can add tasks here when work is deferred.
- AI should read this for open-ended “what next?” / “continue” prompts, or when the user asks to work from the task queue.
- AI/agents may implement tasks from `Ready for AI`; do not dispatch from `Inbox` until the task has acceptance and verification notes.
- This file is local working state, not project history and not a full roadmap.
- Completed work belongs in `docs/WORKLOG.md`; current state belongs in `docs/STATUS.md`.

## Auto-Cleanup Rules

AI should keep this file compact by default whenever it reads or updates the queue:

- Auto-remove exact duplicate tasks.
- Auto-prune `Done Recently` to max 10 compact lines.
- Auto-remove tasks from active sections after all are true:
  - the task is done,
  - verification is recorded,
  - completion is summarized in `docs/WORKLOG.md` or `Done Recently`.
- Auto-move stale, vague, or blocked tasks to `Deferred / Needs Human Review` instead of deleting them.
- Do not delete non-completed human-authored tasks unless the user explicitly asks for cleanup and the task is clearly obsolete or duplicated.
- If the user says “clean tasks” / “dọn tasks”, perform the cleanup pass and report what changed.

## Inbox

<!-- Raw ideas go here first. Refine before moving to Ready for AI. -->

- [ ] TODO task title
  - Why: TODO
  - Context: TODO
  - Expected files: TODO
  - Acceptance: TODO
  - Verification: TODO
  - Risk: low / medium / high

## Ready for AI

<!-- Tasks here should be specific enough for an AI/agent to start without scanning the whole repo. -->

- [ ] TODO ready task
  - Goal: TODO
  - Files likely involved: TODO
  - Constraints: TODO
  - Acceptance: TODO
  - Verification: TODO
  - Notes: TODO

## In Progress

- [ ] TODO active task
  - Owner: human / Claude / Codex / OpenCode / agent
  - Started: TODO YYYY-MM-DD
  - Current state: TODO
  - Next action: TODO

## Blocked / Waiting

- [ ] TODO blocked task
  - Blocker: TODO
  - Needed from human: TODO

## Deferred / Needs Human Review

<!-- AI should move stale/vague/blocked tasks here instead of deleting uncertain human intent. -->

- [ ] TODO deferred task
  - Reason deferred: TODO
  - Last touched: TODO YYYY-MM-DD

## Done Recently

<!-- Keep max 10. Older completed work belongs in docs/WORKLOG.md. -->

- TODO YYYY-MM-DD — task — verification
