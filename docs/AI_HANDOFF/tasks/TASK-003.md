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
