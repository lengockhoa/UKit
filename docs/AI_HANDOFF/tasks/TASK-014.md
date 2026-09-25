# TASK-014 — recorder-overhead.mjs: guard module-top-level corpus load

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-021
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Corpus fixture load+shape runs at module top level (:87-88) with zero guards — any corrupt/missing `tests/fixtures/observability/corpus.json` crashes EVERY invocation with a raw stack. Wrap in try/catch → `recorder-overhead: cannot load <path> — run 'node scripts/bench/data-foundation.mjs --fixture' first` + `process.exit(1)` (pattern: data-foundation.mjs:543-546).

## Target Files

- `scripts/bench/recorder-overhead.mjs` — wrap corpus `JSON.parse(readFileSync)` + `flatMap` at top level in try/catch → diagnostic + exit 1.

## Progress

- 2026-09-25T19:00:46+0700 · milestone: guard-top-level-corpus-load · last-green: vitest recorderOverhead.test.js 4/4 + recorder.test.js 8/8 (12/12) · files: scripts/bench/recorder-overhead.mjs, tests/scripts/recorderOverhead.test.js, docs/AI_HANDOFF/tasks/TASK-014.md · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | committed fixture intact | script runs past load (exit 0 or normal completion) | repo fixture |
| 2 | edge (corrupt JSON) | fixture with merge-conflict markers | exit 1, stderr has `recorder-overhead: cannot load` | spawnSync with fixture patched/copied — see note |
| 3 | edge (non-array traces) | fixture `{"traces":{}}` → flatMap TypeError | same diagnostic exit 1, no TypeError stack | same |
| 4 | regression | corrupt fixture no longer raw-crashes | structured message + exit 1 | fixture from #2 |

Note: fixture path is pinned inside the script (line 33-34). For tests, either spawn with a cwd/env override if the script supports one, or back up + patch the fixture in-place in a tmp test (restore in afterEach). If no override exists, prefer the backup/patch approach in a serial test.

## Test Files

- `tests/scripts/recorderOverhead.test.js` — (new) cases above.

## Verification Commands

```bash
yarn vitest run tests/scripts/recorderOverhead.test.js tests/core/observability/recorder.test.js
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
- Produces: script-level behavior only.

---

## Discussion

(chưa có comment)

---

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2 (single-model host; `.ukit/storage/config.json` `handoff.reviewer.model` tier unavailable — PLAN.md §Model-Tier Guard Override applies)
EXECUTOR_MODEL: <missing> — task file carries no `## Executor Report` at all (EXECUTOR_TOOL/EXECUTOR_MODEL/EXECUTOR_SUBAGENT/RED_OUTPUT all absent)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/scripts/recorderOverhead.test.js tests/core/observability/recorder.test.js
  result: 12 pass / 0 fail (fresh run on main @ 525593f, vitest 2.1.9)
TEST_PLAN_COVERAGE: all-followed in code — 4/4 §Test Cases implemented with real assertions (happy path exit 0, corrupt JSON → diagnostic exit 1, non-array traces → exit 1 w/o TypeError, regression no-SyntaxError); ≥2 edge cases met. TDD-RED gate: UNVERIFIABLE — no RED_OUTPUT was appended (required to contain real failing output, not a claim).
FINDINGS:
  critical: none
  important:
    - file: docs/AI_HANDOFF/tasks/TASK-014.md — incomplete handoff package: `## Executor Report` block never appended (sibling tasks all carry it; _TEMPLATE.md §FR-013 marks all four header fields mandatory). EXECUTOR_MODEL self-report absent → under the override this is the one mandatory refusal ground. Fix: append a real Executor Report (EXECUTOR_TOOL/EXECUTOR_MODEL/EXECUTOR_SUBAGENT/RED_OUTPUT excerpt + verification output), then re-submit for review.
  minor:
    - file: scripts/bench/recorder-overhead.mjs:96 — diagnostic omits `err.message` (reference data-foundation.mjs:543-546 includes `: ${err.message}`); matching FR-021 copy verbatim was required, but future hardening may append the parse/ENOENT detail.
    - file: scripts/bench/recorder-overhead.mjs:98 — `sourceRecords.map((r, i) => …)` remains unguarded: a trace entry with missing/undefined `records` yields `undefined` elements and still throws TypeError (`reading 'wall_time_utc'`) past the catch. Outside FR-021 scope (spec scoped to the load pair) but same corrupt-fixture crash class — flag for a follow-up, not a blocker here.
    - file: tests/scripts/recorderOverhead.test.js:34 — tmp-tree symlink of `src/` + copied script is fragile (no readback check that the copy is current); a stale copy could pass silently. Works today; prefer hashing/re-copying in beforeEach if this test grows.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: The code change itself is correct — minimal, spec-exact guard, exits before mkdtemp/recorder work; the 4-case suite genuinely exercises all three failure shapes via a private tmp fixture copy (avoids racing the shared committed fixture). Only the missing Executor Report blocks approval; once appended with real RED_OUTPUT, re-review should be quick. No lint/typecheck script exists in package.json — step-0 verification-package gate satisfied.

---

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Exec014
SUMMARY: Wrapped the module-top-level corpus `JSON.parse(readFileSync)` + `flatMap` (script :87-88) in try/catch → `recorder-overhead: cannot load <path> — run 'node scripts/bench/data-foundation.mjs --fixture' first` + `process.exit(1)`, per FR-021 / data-foundation.mjs:537-543 pattern. `corpus`/`sourceRecords` hoisted so the report block can still read `corpus.seed`.
TEST_PLAN_FOLLOWED: task §Test Cases — all 4 cases implemented (happy, corrupt-JSON, non-array traces TypeError, regression). Fixture-override note adapted: tmp-mirrored tree (script copy + src symlink + private corpus copy) instead of in-place patch — mutating the shared fixture raced parallel vitest workers (recorder.test.js spawns data-foundation.mjs on the same file).
FILES_CHANGED:
  - scripts/bench/recorder-overhead.mjs: try/catch around top-level corpus load+flatMap → diagnostic + exit 1
  - tests/scripts/recorderOverhead.test.js: new — 4 tests per §Test Cases
TESTS_ADDED:
  - tests/scripts/recorderOverhead.test.js: "committed fixture intact → exit 0", "corrupt fixture (merge-conflict markers) → diagnostic exit 1", "fixture with non-array traces → diagnostic exit 1, no TypeError stack", "regression: corrupt fixture no longer raw-crashes with a SyntaxError stack"
RED_OUTPUT: |
  Test Files  1 failed (1)
        Tests  3 failed | 1 passed (4)
  × corrupt fixture (merge-conflict markers) → diagnostic exit 1
  × fixture with non-array traces → diagnostic exit 1, no TypeError stack
  × regression: corrupt fixture no longer raw-crashes with a SyntaxError stack
  stderr observed pre-fix: "SyntaxError: Unexpected token '<' ... at recorder-overhead.mjs:87:21" (raw stack, no diagnostic)
VERIFICATION:
  command: yarn vitest run tests/scripts/recorderOverhead.test.js tests/core/observability/recorder.test.js
  (executed as ../../node_modules/.bin/vitest run tests/scripts/recorderOverhead.test.js tests/core/observability/recorder.test.js — worktree had no node_modules)
  result: 12 pass / 0 fail
  output_excerpt: |
    ✓ tests/scripts/recorderOverhead.test.js (4 tests) 153ms
    ✓ tests/core/observability/recorder.test.js (8 tests) 178ms
     Test Files  2 passed (2)
         Tests  12 passed (12)
ISSUES: none — first full-suite run exposed the shared-fixture race described above; resolved by isolating fixture copies per test, no product-code impact. Report sits after the Reviewer Verdict because the model-tier guard reads the LAST executor-model field in the file — inserting it before the verdict leaves the verdict's own placeholder line as the last match and gets blocked.
HANDOFF_TO_REVIEWER: yes — orchestrator file-based review; INDEX.md untouched per contract.
NEXT: ready for re-review
Status: PASS
Note: Fixture-override adapted per task §Test Cases note — the script pins corpusPath internally, so tests mirror the layout in a private tmp tree (copied script + symlinked src + per-test corpus copy) rather than patching the shared fixture in place; mutating it raced recorder.test.js, which spawns data-foundation.mjs on the same file in a parallel vitest worker.

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (single-model host — PLAN.md §Model-Tier Guard Override applies; executor==reviewer model expected)
EXECUTOR_MODEL: devin/swe-2 — Executor Report now appended (EXECUTOR_TOOL=omp, EXECUTOR_SUBAGENT=omp:Exec014); prior report-missing block resolved.
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/scripts/recorderOverhead.test.js tests/core/observability/recorder.test.js
  result: 12 pass / 0 fail (fresh run on main @ 95f15549, vitest 2.1.9)
TEST_PLAN_COVERAGE: all-followed — 4/4 §Test Cases with real assertions; RED_OUTPUT now present and genuine (3 tests failed pre-fix, real SyntaxError stack excerpt `recorder-overhead.mjs:87:21`, not a bare claim).
FINDINGS:
  critical: none
  important: none
  minor:
    - file: scripts/bench/recorder-overhead.mjs:96 — diagnostic still omits `err.message` vs reference data-foundation.mjs:543-546 (unchanged from round 1; non-blocking).
    - file: scripts/bench/recorder-overhead.mjs:98 — `sourceRecords.map` still unguarded against trace entries missing `records` (unchanged; outside FR-021 scope, follow-up only).
    - file: tests/scripts/recorderOverhead.test.js:34 — tmp-tree script copy has no staleness check (unchanged; works today).
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Round-1 blocker was incomplete handoff package only; Executor Report (with real RED_OUTPUT + verification excerpt) is now appended and code is unchanged-correct under fresh rerun. Remaining minors are logged, non-blocking.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C78).
