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

## Reviewer Verdict

VERDICT: changes_requested
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS (yarn vitest run tests/hooks/sensitiveDataGuard.test.js tests/consistency/templateParity.test.js tests/consistency/hookWatchdogCoverage.test.js tests/hooks/hookInputBounds.test.js -> 4 files / 59 tests passed; live vs template byte-identical, cmp exit 0)
TEST_PLAN_COVERAGE: partial — 4 cases present, but case 4 (envelope-tag-shaped Bash) does not exercise the new lane (see important #2)
FINDINGS:
  critical: none
  important:
    - .claude/hooks/sensitive-data-guard.sh:297-298 (templates/.claude/hooks/sensitive-data-guard.sh:297-298, byte-identical) — the lane matches only `^\s*<tag\b`, never requiring the closing tag, while the sibling boundary guard at .claude/hooks/skill-router.sh:43-49 requires the full `^<tag...>[\s\S]*</tag>$` block. Reproduced against the live hook: a UserPromptSubmit text that merely STARTS with `<system-reminder>ctx</system-reminder>` followed by typed prose containing a vendor-key-shaped fixture exits 0 with the advisory, whereas the same key in a plain prompt exits 2 with BLOCKED. A typed secret prefixed by a one-line notification/reminder quote now reaches model context. Fix: take the lane only for a complete envelope block (open + matching close, per skill-router's block() helper), and add a test asserting "typed text after a closed envelope still blocks (exit 2)".
    - tests/hooks/sensitiveDataGuard.test.js:370-373 — test case 4 does not exercise the lane: scanSecretText already matches the AWS-shaped fixture inside the bash command string, so the exit 2 comes from the pre-existing PreToolUse path and would still pass if the lane had been wired into the Bash channel. Re-assert prompt-channel-only scope with a bash command carrying an envelope tag but NO format-true secret (expected 0), or drop the row.
    - tests/hooks/sensitiveDataGuard.test.js:122-129 — the rename and exit-2 -> exit-0 flip for the keyword-assignment prompt is not covered by this task: it lands in commit 2652bbf (TASK-014 bounded stdin), not in the TASK-033 commit 57cf46f, and the 8122f64..af90d26 range never touches the keyword-assignment lane (format-true-only already at 8122f64). Not a TASK-033 regression, but a fail-closed assertion was converted into an allow assertion with no anti-regression test pinning the format-true-only policy. Add a test that pins the intended policy with the owner-directive rationale, or record the policy change on TASK-014's report.
  minor:
    - tests/hooks/sensitiveDataGuard.test.js:343-348 — the system-reminder / cross-session-message loop asserts only exit status; it does not re-assert the redaction invariant (fixture absent from stdout and stderr) that the task-notification test asserts. Extend the loop for parity.
    - templates/.claude/hooks/sensitive-data-guard.sh:10-12 — the file header still describes egress channel 3 as "UserPromptSubmit prompt text containing high-confidence secret patterns"; it does not mention the machine-envelope lane added at :288-303. Update the header so the channel list matches the code.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: Executor RED claim is honest — reverting the template hook to 8122f64 and re-running reproduced "Tests 2 failed | 39 passed (41)" exactly; the 4-file gate is green and live/template parity holds (cmp exit 0). The stall path itself IS bounded and not merely moved (stdin staging + 3000 ms node self-deadline unchanged; fail-closed refuse overflow intact, nothing echoed). The blocking issue is the loosened match boundary. Vendor-side Secret Guard half stays out of this repo.
