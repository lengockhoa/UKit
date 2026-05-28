# Handoff Rules

## Token Budget (MANDATORY)

- **Combined handoff reads must stay under 200 lines per request.**
- Read order: `ACTIVE.md` (if needed) → `INDEX.md` (scan tasks) → single `tasks/TASK-xxx.md` (implement one task).
- Do NOT read `RULES.md` every request — only when you need flow clarification.
- Do NOT read multiple task files in one request.
- If ACTIVE.md + INDEX.md + task file would exceed budget, read only the task file.
- Auto-compact: if any single handoff file exceeds 80 lines, trigger `clear handoff` immediately.

## How Human Submits Ideas

- Natural language is enough: `ukit:handoff`, `gom ý tưởng`, `chia task`, `đưa vào handoff`.
- If request is already a concrete task (clear file/logic/output, small enough to do now), bypass handoff and execute directly.
- If request is broad/ambiguous/multi-step, use handoff.

## Handoff Flow

1. Human submits ideas → AI writes to `PLAN.md`.
2. Human approves plan → AI splits into `tasks/TASK-xxx.md` + updates `INDEX.md`.
3. AI implementer reads `INDEX.md` → picks task → reads `tasks/TASK-xxx.md` → implements.
4. After implementation → update `INDEX.md` status, archive cycle if done.

## Task Gate

A task is `ready` only when it has:
- Clear target files
- Clear action
- Dependencies stated
- Verification command
- Acceptance criteria

Missing any → `needs_breakdown`, `blocked`, or `needs_human`.

## Clear Handoff

1. Archive current cycle → `archive/cycle-NNN.md`.
2. If archive > 3 files → delete oldest, append 1-line summary to `HISTORY.md`.
3. Reset `ACTIVE.md` to empty template.
4. Clear `INDEX.md`.
5. Delete all files in `tasks/`.
6. Clear `PLAN.md`.

## Docs Sync

After cycle, update affected docs only: `WORKLOG.md`, `PROJECT.md`, `CODE_MAP.md`, `CHANGELOG.md`.
