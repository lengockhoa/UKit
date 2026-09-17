# TASK-033 — Deliver machine-generated notification envelopes instead of blocking them

- Status: `pending_review`
- Size: `M`
- Owner: main orchestrator (user-ordered mid-cycle 2026-09-17: "Lỗi bị dừng này nữa nè … lên plan fix bug này luôn")
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` — Addendum (mid-cycle addition, not part of original C19 scope)

## Goal
Two stall classes observed live in a downstream project (screenshots 2026-09-17):
1. UKit's own sensitive-data gate blocked a harness-injected `<task-notification>` UserPromptSubmit
   because the notification quoted a fixture token (AWS-key-shaped) — the notification was dropped and
   the pipeline sat at "Waiting for 1 background agent".
2. Separately, the vendor gateway's own secret filter (UNIC "Secret Guard") blocked entire model
   requests containing secret-shaped TEST FIXTURES — killing 2 executor agents silently and even
   blocking orchestrator replies that quoted fixture strings. That layer is vendor-side and outside
   this repo; the fix here is (a) the envelope lane, and (b) documentation so executor briefs
   reference fixture FILES by path instead of pasting fixture values into prompts.

## Target Files
- `templates/.claude/hooks/sensitive-data-guard.sh` — machine-envelope lane in the UserPromptSubmit branch.
- `.claude/hooks/sensitive-data-guard.sh` — live mirror (cp'd).
- `tests/hooks/sensitiveDataGuard.test.js` — 4 new tests.
- `docs/AI_HANDOFF/PLAN.md`, `docs/AI_HANDOFF/INDEX.md` — addendum + row.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | task-notification envelope quoting an AWS-key-shaped fixture | exit 0 + JSON systemMessage; value never echoed on stdout/stderr |
| happy | system-reminder / cross-session-message envelopes | exit 0 |
| edge | the SAME fixture in a user-typed prompt | exit 2 (fail-closed unchanged) |
| edge | envelope-tag-shaped BASH command | exit 2 (lane is prompt-channel-only) |

## Verification Commands
```bash
yarn vitest run tests/hooks/sensitiveDataGuard.test.js tests/consistency/templateParity.test.js tests/consistency/hookWatchdogCoverage.test.js tests/hooks/hookInputBounds.test.js
```
Lint/typecheck: N/A. `bash -n` on the wrapper.

## Acceptance Criteria
- [x] Machine envelopes on UserPromptSubmit deliver (exit 0) with a redacted advisory (labels/counts only).
- [x] User-typed prompts, Read/Grep/Bash channels, allowlist and overflow refuse posture unchanged.
- [x] Gate remains fail-closed and default-ON; no detected value is ever echoed.
- [x] Live/template byte-identical.

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: - (inline on main tree; user-ordered mid-wave fix)
RED_OUTPUT: `yarn vitest run tests/hooks/sensitiveDataGuard.test.js` → `Tests  2 failed | 39 passed (41)` — both new envelope tests failed with status 2 (no envelope lane existed); the two fail-closed guard tests already passed.
Implementation: `MACHINE_ENVELOPE_RE = /^\s*<(?:task-notification|system-reminder|cross-session-message)\b/i` checked only when `event === 'UserPromptSubmit'`; on match, emit stdout JSON `systemMessage` (count + unique labels, truncated at 3, explicit "never repeat the values") and exit 0. Placed after the findings-empty exit-0, before the block message; all other events/channels keep the fail-closed block path. Overflow refuse and allowlist logic untouched.
Verification Output: after `bash -n` + live-mirror cp, the 4-file run → `Test Files  4 passed (4) / Tests  59 passed (59)` (41 guard incl. 4 new, parity byte-equal, watchdog coverage, H01 bounds).
Note: the vendor-side gateway filter (Secret Guard) is NOT UKit code and cannot be fixed here. Mitigations documented for briefs: reference fixture FILES by path (the model can Read them locally) instead of pasting fixture values; `SECRET_GUARD_ALLOWLIST` is the vendor escape hatch for sample values.
Update 2026-09-17: the USER confirmed they fixed the vendor-side Secret Guard on the gateway ("tôi đã fix rồi") — vendor half resolved upstream; repo-side mitigations remain documented practice.
Status: PASS
