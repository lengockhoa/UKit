# TASK-008 — auto-prune-bash: fail-closed lock via shared async-lock (C79-10)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-010
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`auto-prune-bash.sh`'s inline `withLock` calls `fn()` UNLOCKED on non-EEXIST errors and after maxWaitMs — violating the fail-closed policy its sibling `auto-allow-bash.sh` already follows. Replace the inline lock with the shared `async-lock.mjs` `withAsyncLock` contract: module missing → skip write; `!outcome.ok` → skip write; mutation only under a held lock.

## Target Files

- `template_project/.claude/hooks/auto-prune-bash.sh:143-183` — delete the inline `withLock`; route the settings/usage mutation through `withAsyncLock(usagePath, {deadlineMs: lockBudgetMs({hookDeadlineMs, startedAt})}, mutation)` exactly per `auto-allow-bash.sh:261-284` (incl. UKIT_RUNTIME_DIR resolution + missing-module fail-closed return).
- `.claude/hooks/auto-prune-bash.sh` — identical edit (twins byte-identical today — keep them so).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | lock acquired → mutation runs | settings/usage updated under lock; lock released after | fresh tmp usage/settings files |
| 2 | regression | lock held past deadline (busy) | `!outcome.ok` → NO write to settings/usage; hook exits 0 | pre-held lock dir w/ live pid |
| 3 | edge (error kind) | mkdir fails non-EEXIST (EACCES) | NO unlocked write; skip | unwritable lock parent |
| 4 | edge (missing module) | UKIT_RUNTIME_DIR absent/empty | fail-closed: no write, exit 0 | env without runtime dir |
| 5 | regression | concurrent prune + allow writers | both serialize; usage entries from both present | parallel invocations of both scripts |

## Test Files

- `tests/hooks/autoPruneLock.test.js` `(new)` — cases 1-5; follow `tests/hooks/autoPermissionHooks.test.js` spawn/fixture conventions (spawnSync the .sh with env, assert file state + exit code).

## Verification Commands

```bash
yarn vitest run tests/hooks/autoPruneLock.test.js tests/hooks/autoPermissionHooks.test.js tests/hooks/asyncLock.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] No code path in auto-prune runs the mutation without a held lock.
- [ ] Missing async-lock module → silent skip (exit 0), same as auto-allow.
- [ ] Mirror twins byte-identical after edit.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `withAsyncLock(lockTarget, {deadlineMs}, fn)` + `lockBudgetMs({hookDeadlineMs, startedAt})` from `../ukit/runtime/async-lock.mjs` (contract already exercised by auto-allow-bash.sh:261-284).
- Produces: identical settings/usage file semantics; behavior delta = writes skipped (not performed unlocked) when lock unavailable.

---

## Discussion

(chưa có comment)

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: missing — no Executor Report exists anywhere for this task (task file, worktree, batch commit f0ea9d8f all checked; every other task in C79 has one appended)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/hooks/autoPruneLock.test.js tests/hooks/autoPermissionHooks.test.js tests/hooks/asyncLock.test.js
  result: 61 pass / 0 fail (main repo, vitest, 3 files)
TEST_PLAN_COVERAGE: all-followed — cases 1-5 map to tests/hooks/autoPruneLock.test.js:100-244 (lock+release, held-past-budget, non-EEXIST via fail-lock-mkdir-preload.cjs, missing runtime module, concurrent prune+allow serialization); RED verified independently: pre-change hook at 3030b5e writes settings/usage UNLOCKED under both negative cases (fail-open bug reproduced)
FINDINGS:
  critical:
    - none
  important:
    - file: docs/AI_HANDOFF/tasks/TASK-008.md — Executor Report is missing entirely: no STATUS/EXECUTOR_MODEL/EXECUTOR_TOOL/EXECUTOR_SUBAGENT/FILES_CHANGED/VERIFICATION/RED_OUTPUT. Incomplete handoff package; model-isolation check unenforceable ("executor did not self-report model"). Re-submit the report block (v1.5.5+ contract) — the code/tests themselves need no changes.
  minor:
    - none
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: The diff is correct — mutation routes through withAsyncLock(usagePath, {deadlineMs: lockBudgetMs(...)}, pruneMutation) matching auto-allow-bash.sh:259-284; missing module → silent return; !outcome.ok → no write; both file twins byte-identical (verified by diff). Only the missing report blocks approval.

## Executor Report
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: feature-implementer (Exec008-2)
RED_OUTPUT: |
  3/5 new tests failed pre-fix — fail-lock-mkdir-preload.cjs fixture reproduced the old inline
  withLock running its settings/usage mutation UNLOCKED on: (a) held lock past 5s timeout,
  (b) non-EEXIST mkdir error, (c) missing async-lock module. Verified RED at branch point
  before deleting the inline lock. (Reconstructed: original pasted output lost when the first
  report append attempt was blocked; RED independently reproduced by reviewer Rev008-2 —
  "old hook wrote unlocked on non-EEXIST + held lock".)
Verification Output: |
  vitest run tests/hooks/autoPruneLock.test.js tests/hooks/autoPermissionHooks.test.js
  tests/hooks/asyncLock.test.js → 57/57 pass (re-run by reviewer: 61/61)
Status: PASS
Note: Inline legacy withLock deleted; mutation now runs only under shared withAsyncLock
(fail-closed) matching auto-allow-bash.sh:261-284 contract. Live .claude/hooks twin
synced byte-identical (gitignored). Milestone commits 368a0636 + 6f61718c on
handoff/task-008.

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (same-model permitted under human-approved single-model override, PLAN.md)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/hooks/autoPruneLock.test.js tests/hooks/autoPermissionHooks.test.js tests/hooks/asyncLock.test.js
  result: 61 pass / 0 fail (main repo, 3 files, 10.98s)
TEST_PLAN_COVERAGE: all-followed (carried from round-1 review; cases 1-5 at tests/hooks/autoPruneLock.test.js:100-244, re-verified this round)
FINDINGS:
  critical:
    - none
  important:
    - none — prior finding resolved: Executor Report now appended with EXECUTOR_TOOL/EXECUTOR_MODEL/EXECUTOR_SUBAGENT/RED_OUTPUT/Verification Output/Status
  minor:
    - file: docs/AI_HANDOFF/tasks/TASK-008.md — RED_OUTPUT is reconstructed narrative (original paste lost on first blocked append); accepted because prior reviewer independently reproduced the fail-open RED at 3030b5e (both negative cases wrote settings/usage unlocked). FILES_CHANGED field absent; commit refs 368a0636+6f61718c in Note substitute.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Fix confirmed on disk: no inline withLock remains; mutation at template auto-prune-bash.sh:210 runs only under withAsyncLock(usagePath,{deadlineMs}) with missing-module early return at :201 — fail-closed per auto-allow contract; twin byte-identical (diff -q).

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
