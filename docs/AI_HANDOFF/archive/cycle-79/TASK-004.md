# TASK-004 — output-compression mirror: port persistRawOutput EACCES guard (C79-05)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

The shipped `output-compression.mjs` twins never received C78 FR-006: `persistRawOutput` still throws on mkdir/writeFile failure → PostToolUse Bash compression exits 1 and the model loses the compressed output entirely. Port the `src/core/output/index.js` guard verbatim.

## Target Files

- `template_project/.claude/ukit/runtime/output-compression.mjs:515-544` + `.claude/ukit/runtime/output-compression.mjs` — BOTH twins, identical edit: wrap persistRawOutput mkdir+writeFile in try/catch → `{rawSaved:false, rawPath:'', rawBytes:0}` on failure (verbatim port of `src/core/output/index.js` C78 FR-006). Twins byte-identical today — keep them so.
## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | compress + persist raw to writable tee dir | `{rawSaved:true, rawPath, rawBytes>0}`, compression result present | tmp dir mirror import |
| 2 | regression | tee dir write fails (EACCES/ENOSPC) | returns `{rawSaved:false, rawPath:'', rawBytes:0}`; compression result still returned — function resolves, never throws | chmod/unwritable dir or mocked writeFile |
| 3 | edge (missing dir) | tee parent mkdir fails | same `{rawSaved:false}` degrade, no throw | ENOENT-rooted unwritable path |

## Test Files

- `tests/core/outputCompression.test.js` — add mirror-imported case (file exists).
- `tests/hooks/outputCompressionHook.test.js` — hook-level no-crash case (file exists).

## Verification Commands

```bash
yarn vitest run tests/core/outputCompression.test.js tests/hooks/outputCompressionHook.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Mirror twins byte-identical to each other after edit.
- [ ] Compression result reaches the model even when raw persist fails.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — port is verbatim from `src/core/output/index.js` (already-fixed twin).
- Produces: `persistRawOutput` return shape `{rawSaved, rawPath, rawBytes}` — failure variant added to mirrors (already exists in src).

---

## Discussion

(chưa có comment)

- 2026-09-25T22:28:30+07:00 · milestone: persistRawOutput FR-006 guard → GREEN · last-green: 39/39 vitest pass (3 new mirror/hook tests incl. 3 RED-confirmed) · files: template_project/.claude/ukit/runtime/output-compression.mjs,.claude/ukit/runtime/output-compression.mjs,tests/core/outputCompression.test.js,tests/hooks/outputCompressionHook.test.js · drift: .claude twin only exists in main checkout (gitignored) — edited there to keep twins byte-identical per §Target Files

## Executor Report

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: Exec004-3
TEST_PLAN_FOLLOWED: task §Test Cases (3 cases) — adapted to subprocess-level: mirror exports no library API (persistRawOutput is private to CLI main()), so cases run `node output-compression.mjs` + the real `compress-output.sh` hook with hook JSON on stdin, asserting exit 0 + compressed summary + degraded {rawSaved:false, rawPath:'', rawBytes:0} history row.
FILES_CHANGED:
  - template_project/.claude/ukit/runtime/output-compression.mjs: wrapped persistRawOutput mkdir+writeFile in try/catch → {rawSaved:false, rawPath:'', rawBytes:0} on failure (verbatim port of src/core/output/index.js C78 FR-006)
  - .claude/ukit/runtime/output-compression.mjs: identical edit (gitignored twin; only exists in main checkout)
  - tests/core/outputCompression.test.js: new describe "runtime mirror unwritable tee (TASK-004)" — 3 subprocess cases (happy / mkdir-blocked / chmod-0 writeFile EACCES)
  - tests/hooks/outputCompressionHook.test.js: new "still returns the compressed summary when the tee dir is unwritable" hook-level no-crash case
RED_OUTPUT: |
  FAIL tests/core/outputCompression.test.js > exits 0 ... tee dir is not writable
    Error: Command failed: node output-compression.mjs
    [UKit] Failed to compress tool output: EACCES: permission denied, open '…/.ukit/storage/cache/tee/npx-vitest-run-N9snf0lUmUUJ21DX.log'
  FAIL tests/hooks/outputCompressionHook.test.js > still returns the compressed summary when the tee dir is unwritable
    Error: Command failed: compress-output.sh
    [UKit] Failed to compress tool output: EEXIST: file already exists, mkdir '…/.ukit/storage/cache/tee'
  Test Files 2 failed (2) — Tests 3 failed | 36 passed (39)
Verification Output:
  command: ../../node_modules/.bin/vitest run tests/core/outputCompression.test.js tests/hooks/outputCompressionHook.test.js
  result: 39 pass / 0 fail — exit 0
  output_excerpt: |
    ✓ tests/core/outputCompression.test.js (26 tests) 221ms
    ✓ tests/hooks/outputCompressionHook.test.js (13 tests) 1695ms
    Test Files 2 passed (2) — Tests 39 passed (39)
  parity: diff -q confirms worktree template + main template + .claude twins byte-identical post-edit
Status: DONE
Note: Twins kept byte-identical (df-stamped DFEB across all 3 copies). Compression result + summary + history row reach the model on persist failure; no dangling "Full output:" hint (pre-existing rawPath='' guard). Milestone commit f0488bf7 on handoff/task-004.

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2 (single-model host override, human-approved per PLAN.md — executor==reviewer model expected)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/core/outputCompression.test.js tests/hooks/outputCompressionHook.test.js
  result: 39 pass / 0 fail (2 files) — fresh PASS in main checkout
TEST_PLAN_COVERAGE: all-followed — 3/3 cases (happy writable tee, regression mkdir-blocked EEXIST, edge chmod-0 writeFile EACCES); subprocess-level adaptation justified (mirror exports no library API; persistRawOutput is private to CLI main); RED_OUTPUT contains real assertion output (EACCES/EEXIST tracebacks, 3 failed | 36 passed).
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved
NOTES: Port is verbatim-identical to src/core/output/index.js:467-471 (same try/catch, same {rawSaved:false,rawPath:'',rawBytes:0} degrade; sweep stays outside try with its own catch on both sides). Twins confirmed byte-identical via diff -q. Comment tag "TASK-003 / FR-006" intentionally preserved for verbatim parity with src.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
