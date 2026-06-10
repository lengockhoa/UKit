# TASK-002 — Mirror handoff-fullstack command into templates/

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3

## Goal

Copy the authoritative `.claude/commands/ukit/handoff-fullstack.md` (produced by TASK-001) to
`templates/.claude/commands/ukit/handoff-fullstack.md` so the new command ships with the UKit
template scaffold. The two files must be byte-identical.

## Target Files

- `templates/.claude/commands/ukit/handoff-fullstack.md` — NEW file (exact copy of the
  authoritative source). Create the parent directory if needed (`mkdir -p`).

Recommended approach: `mkdir -p templates/.claude/commands/ukit && cp
.claude/commands/ukit/handoff-fullstack.md templates/.claude/commands/ukit/handoff-fullstack.md`.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | structural (happy) | `mirror_created` | `test -f` succeeds (mirror exists) | TASK-001 done |
| 2 | structural (happy) | `mirror_identical` | `diff` of source vs mirror is empty ("Files match") | source present |
| 3 | edge | `mirror_parent_exists` | copy succeeds even when `templates/.claude/commands/ukit/` already exists (`mkdir -p` idempotent, no error) | parent dir present |

## Test Files

- No separate test files. Verification is the shell assertions below.

## Verification Commands

```bash
test -f templates/.claude/commands/ukit/handoff-fullstack.md && echo "MIRROR-EXISTS"
diff .claude/commands/ukit/handoff-fullstack.md templates/.claude/commands/ukit/handoff-fullstack.md && echo "Files match"
# idempotency / parent-exists edge:
mkdir -p templates/.claude/commands/ukit && echo "MKDIR-IDEMPOTENT-OK"
```

## Acceptance Criteria

- [ ] `templates/.claude/commands/ukit/handoff-fullstack.md` exists.
- [ ] `diff` against the authoritative source returns empty ("Files match").
- [ ] Re-running `mkdir -p` on the existing parent dir does not error.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 phải done trước (mirror nguồn từ file của TASK-001).

---

## Discussion

(chưa có comment)

---

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-6
EXECUTOR_SUBAGENT: feature-implementer
Verification Output:
  MIRROR-EXISTS
  Files match
Status: PASS
Note: none

---

## Reviewer Verdict
VERDICT: approved
REVIEWER_MODEL: claude-opus-4-8 (reviewer lane, config handoff.reviewer.model=unic-smart)
EXECUTOR_MODEL: claude-sonnet-4-6
VERIFICATION_RERUN: PASS (MIRROR-EXISTS, Files match, mkdir -p idempotent)
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved
