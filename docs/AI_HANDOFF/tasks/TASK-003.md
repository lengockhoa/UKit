# TASK-003 — output: guard persistRawOutput tee write

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-006
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`persistRawOutput`'s mkdir+writeFile of the raw-output tee gets a guard so an unwritable `.ukit/storage/tee/` doesn't reject `captureCompressedToolOutput` — compression result still flows.

## Target Files

- `src/core/output/index.js` — `persistRawOutput` (:460-461) wrap mkdir+writeFile → on failure return `{rawSaved:false, rawPath:'', rawBytes:0}`.

## Progress

- 2026-09-25T18:42:35+0700 · milestone: GREEN+verify · last-green: 34/34 tests pass (outputCompression 22 + hook 12) · files: src/core/output/index.js, tests/core/outputCompression.test.js · drift: none
- 2026-09-25T19:22:00+0700 · milestone: fix-round-1 GREEN+verify · last-green: 35/35 tests pass (outputCompression 23 + hook 12) · files: src/core/output/index.js, template_project/.claude/ukit/runtime/output-compression.mjs, tests/core/outputCompression.test.js · drift: template mirror guarded to keep twin implementations identical (verdict's own fix sketch + mirror-invariant comments)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | writable tee dir | rawSaved:true, rawPath set, rawBytes>0 | tmp project root |
| 2 | edge (EACCES) | tee dir unwritable | `{rawSaved:false, rawPath:'', rawBytes:0}`, no throw | chmod 0555 tee dir or mocked fs |
| 3 | edge (ENOSPC) | writeFile rejects ENOSPC | same zeroed result, no rejection | mock fs.writeFile reject |
| 4 | regression | captureCompressedToolOutput with unwritable tee | resolves with compression result, no unhandled rejection | call chain at :1323 |

## Test Files

- `tests/core/outputCompression.test.js` — add cases above (file exists).

## Verification Commands

```bash
yarn vitest run tests/core/outputCompression.test.js tests/hooks/outputCompressionHook.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `persistRawOutput(projectRoot, {…})` → `Promise<{rawSaved:boolean, rawPath:string, rawBytes:number}>` — never rejects on fs failure.

---

## Discussion

- Executor note (Exec003-2): `template_project/.claude/ukit/runtime/output-compression.mjs` carries a mirrored `persistRawOutput` (:512-548) with the same unguarded `mkdir`+`writeFile` at :536-537 — the same crash surface exists in the shipped hook runtime. FR-006 / Target Files scope this task to `src/core/output/index.js` only; reviewer/orchestrator may want a follow-up task to mirror the guard (the file already mirrors the sweep-bound implementation).

---

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: Exec003-2 (feature-implementer)
SUMMARY: `persistRawOutput` in `src/core/output/index.js` now wraps its `fs.mkdir`+`fs.writeFile` tee persist in try/catch; on any fs failure (EACCES, ENOSPC, EEXIST-on-non-dir, …) it returns `{rawSaved:false, rawPath:'', rawBytes:0}` instead of rejecting, so `captureCompressedToolOutput` still resolves with the compression result and records history.
TEST_PLAN_FOLLOWED: task §Test Cases — happy path (pre-existing tee-persist test), EACCES-equivalent edge (non-dir at tee path), ENOSPC edge (mocked writeFile rejection), regression (full call chain resolves + history entry).
FILES_CHANGED:
  - src/core/output/index.js: try/catch around mkdir+writeFile in persistRawOutput → zeroed `{rawSaved:false, rawPath:'', rawBytes:0}` on fs failure
  - tests/core/outputCompression.test.js: +3 tests in `output compression — unwritable tee storage (TASK-003)` describe
TESTS_ADDED:
  - tests/core/outputCompression.test.js: returns zeroed raw-output metadata instead of rejecting when the tee dir is unwritable; returns zeroed raw-output metadata instead of rejecting when the tee write hits ENOSPC; resolves with the compression result and records history when the tee dir is unwritable

RED_OUTPUT (before fix — `yarn vitest run tests/core/outputCompression.test.js`):
```
 FAIL  tests/core/outputCompression.test.js > output compression — unwritable tee storage (TASK-003) > returns zeroed raw-output metadata instead of rejecting when the tee dir is unwritable
Error: EEXIST: file already exists, mkdir '…/blocked-tee/.ukit/storage/cache/tee'
 ❯ persistRawOutput src/core/output/index.js:460:3
 ❯ Module.captureCompressedToolOutput src/core/output/index.js:1323:11
 FAIL  … > returns zeroed raw-output metadata instead of rejecting when the tee write hits ENOSPC
Error: no space left on device
 FAIL  … > resolves with the compression result and records history when the tee dir is unwritable
Error: EEXIST: file already exists, mkdir '…/blocked-tee-chain/.ukit/storage/cache/tee'
 Test Files  1 failed (1)
      Tests  3 failed | 19 passed (22)
```

VERIFICATION:
  command: yarn vitest run tests/core/outputCompression.test.js tests/hooks/outputCompressionHook.test.js
  result: 34 pass / 0 fail (exit 0)
  output_excerpt: |
    ✓ tests/core/outputCompression.test.js (22 tests) 54ms
    ✓ tests/hooks/outputCompressionHook.test.js (12 tests) 1699ms
    Test Files  2 passed (2)
         Tests  34 passed (34)
    Done in 2.14s.

ISSUES: Shipped-runtime mirror `template_project/.claude/ukit/runtime/output-compression.mjs:536-537` has the identical unguarded write; out of this task's declared Target Files — flagged in Discussion for a follow-up.
HANDOFF_TO_REVIEWER: yes — STATUS DONE, handoff.reviewer verdict required by acceptance criteria.
NEXT: ready for review

Status: PASS
Note: none beyond the mirror-file follow-up flagged in Discussion.

## Executor Report (fix round 1)

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: Fix003 (feature-implementer, worktree .worktrees/fix-003)
SUMMARY: Reviewer important finding fixed — `buildRecoveryHintSummary` (src/core/output/index.js:312) now early-returns `null` when `rawPath` is falsy, so a failed tee persist no longer appends a dangling `- Full output: ` line to the user-facing summary. Same guard mirrored into `template_project/.claude/ukit/runtime/output-compression.mjs:374` to keep the twin implementations identical (currently defensive there — mirror's persistRawOutput still rejects; lands as precedent for its follow-up guard task).
TEST_PLAN_FOLLOWED: reviewer verdict fix sketch — regression test asserts no `Full output:` line on tee failure.
FILES_CHANGED:
  - src/core/output/index.js: `if (!rawPath) return null;` at top of buildRecoveryHintSummary
  - template_project/.claude/ukit/runtime/output-compression.mjs: identical guard mirrored (twin-implementation invariant)
  - tests/core/outputCompression.test.js: +1 regression test `does not append a dangling Full-output hint when the tee persist fails`
TESTS_ADDED:
  - tests/core/outputCompression.test.js: does not append a dangling Full-output hint when the tee persist fails

RED_OUTPUT (before fix — new test):
```
FAIL tests/core/outputCompression.test.js > output compression — unwritable tee storage (TASK-003) > does not append a dangling Full-output hint when the tee persist fails
Received summary ends: "- Full output: "
 Tests  1 failed | 22 passed (23)
```

VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/core/outputCompression.test.js tests/hooks/outputCompressionHook.test.js
  result: 35 pass / 0 fail (exit 0)
  output_excerpt: |
    ✓ tests/core/outputCompression.test.js (23 tests) 60ms
    ✓ tests/hooks/outputCompressionHook.test.js (12 tests) 1694ms
    Test Files  2 passed (2)
         Tests  35 passed (35)

ISSUES: none — verdict's two minor findings left per contract (mirror unguarded write = follow-up task; partial tee file on mid-write failure = benign, swept by age).
HANDOFF_TO_REVIEWER: yes — fix round 1, verdict criterion needs re-review.
NEXT: ready for re-review

Status: PASS
Note: none.

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (single-model host — PLAN.md §Model-Tier Guard Override applies; independence via fresh rerun)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/core/outputCompression.test.js tests/hooks/outputCompressionHook.test.js
  result: 35 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — 4 §Test Cases present plus fix-round regression test; real RED_OUTPUT (EEXIST/ENOSPC stack traces) on file
FINDINGS:
  critical:
    - none — prior important finding (dangling `- Full output: ` hint) confirmed fixed: `if (!rawPath) return null;` at src/core/output/index.js:315, mirrored at template_project/.claude/ukit/runtime/output-compression.mjs:377; caller null-checks at :1345 before use
  important:
    - none
  minor:
    - file: template_project/.claude/ukit/runtime/output-compression.mjs:539-540 — mirror persistRawOutput still rejects on unwritable tee dir (same crash surface in shipped hook runtime); deferred to a follow-up task per prior verdict — no task currently covers it, orchestrator should schedule one
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Fix is correct and minimal; regression test asserts no dangling hint line and fresh run passes. The mirrored rawPath guard is inert until the mirror's own persistRawOutput guard lands — intentional twin-parity, not a defect.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C78).
