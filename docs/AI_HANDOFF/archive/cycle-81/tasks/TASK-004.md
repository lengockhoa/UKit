# TASK-004 — Crash capture: bounded `crashes/` dir + signal handlers

- Status: `pending_review`
- Size: `S`
- Wave: `1`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR04, §7, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`emit/crash.js` registers process handlers (uncaughtException,
unhandledRejection, SIGINT, SIGTERM) that write a bounded
`crashes/crash-<boot>-<seq>.json` crash record — best-effort, never throws,
FIFO cap 10. `readCrashReports(root)` returns parsed crashes + coverage for
projection/health surfaces.

## Target Files

- `src/core/observability/emit/crash.js` — NEW: `registerCrashCapture({root,writerId,bootId,now?}) → {ok:true,dispose}|{ok:false,reason}`; `readCrashReports(root) → {ok:true,crashes:[],coverage:{files,parsed,corrupt,expired}}|{ok:false,reason}`; dir creation, FIFO prune, atomic temp-rename write.

## Progress
- 2026-09-26T11:03:00+07:00 · milestone: crash-capture green · last-green: 11/11 crash.test.js passed; 456/458 observability suite (2 rollout fails = pre-existing release-parity env) · files: src/core/observability/emit/crash.js, tests/core/observability/crash.test.js · drift: none
- 2026-09-26T17:48:50+07:00 · milestone: fix-round-1 fatal-exit + double-registration · last-green: 15/15 crash.test.js; 561/563 observability suite (2 rollout fails = pre-existing worktree env, unchanged) · files: src/core/observability/emit/crash.js, tests/core/observability/crash.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | injected uncaught error → one valid crash JSON in crashes/ | file parses; `semantic_name:'telemetry.crashed'`, codes/digest payload, no raw paths/args | `capture._onError(new Error('x'))` direct call |
| 2 | edge-boundary | 12 crash writes | only 10 newest files kept, FIFO | 12 sequential captures |
| 3 | edge-permission | unwritable root | `{ok:false,reason:'io_*'}`; handler installed but silent; process never crashes from capture | chmod-0 tmp root |
| 4 | unit | readCrashReports on 2 valid + 1 corrupt file | crashes=2, coverage.corrupt=1 | forged dir |
| 5 | edge-empty | missing crashes/ dir | `{ok:true,crashes:[],coverage zero}` | absent dir |
| 6 | unit | dispose() removes handlers | process.listenerCount restored | register→dispose |

## Test Files

- `tests/core/observability/crash.test.js` — NEW.

## Verification Commands

```bash
npx vitest run tests/core/observability/crash.test.js
npx vitest run tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; suite green.
- [ ] Handler never swallows the original signal semantics (re-emit/exit path preserved or documented delegate).
- [ ] Crash payload passes sanitizeObserved-shaped allowlist (codes/digest only — no stack strings with paths).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `SEMANTIC_REGISTRY['telemetry.crashed']` (TASK-001 adds the name; this task hard-codes the literal string — no import dependency), `ioReason` from `segments/internal.js`.
- Produces: `registerCrashCapture`, `readCrashReports` — consumed by TASK-005 lifecycle (registers at start) and TASK-011/016 (projection + doctor surfacing).

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
Payload must NOT contain raw stack strings (paths leak) — store `error_kind`, hashed digest of normalized frames, exit_code. If `telemetry.crashed` isn't in the registry yet (TASK-001 lands later), the literal still validates once TASK-001 lands; keep emission through the same allowlist shape to be safe either way.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

---

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:feature-implementer (ExecTask004, worktree .worktrees/task-004 @ branch handoff/task-004)
SUMMARY: New `src/core/observability/emit/crash.js` — `registerCrashCapture({root,writerId,bootId,now?})` installs uncaughtException/unhandledRejection/SIGINT/SIGTERM handlers that write bounded `crashes/crash-<boot>-<seq>.json` records (temp-write+rename, FIFO cap 10, sync fs only, never throws) through the `sanitizeObserved` allowlist gate; `readCrashReports(root)` returns parsed records + `{files,parsed,corrupt,expired}` coverage. Original semantics preserved: signals remove-our-listener then re-`process.kill(self)` (delegate listener suppresses re-kill); sole-listener uncaught/unhandled print the original stack and `exit(1)` — re-throw was measured to exit 7, so the default is reproduced explicitly.
TEST_PLAN_FOLLOWED: task §Test Cases 1-6 all implemented + 3 added subprocess semantic-preservation tests (SIGTERM die-by-signal, uncaughtException exit 1 + stderr stack, SIGINT delegate survives) covering AC2; plus non-Error reason and injected-clock cases (11 tests total).
FILES_CHANGED:
  - src/core/observability/emit/crash.js: NEW — registerCrashCapture/readCrashReports, MAX_CRASH_FILES=10, CRASH_EXPIRY_MS=30d; payload {kind,codes[],digest,signal|error_kind,exit_code}, digest = sha256 of normalized stack frames (fn+basename only, line:col stripped)
  - tests/core/observability/crash.test.js: NEW — 11 tests
TESTS_ADDED:
  - tests/core/observability/crash.test.js: injected-error write, non-Error no-leak, 12-write FIFO cap, unwritable root io_*+silent, readCrashReports corrupt coverage, missing-dir empty, dispose restores listener counts, injected clock, SIGTERM/uncaughtException/SIGINT-delegate subprocess semantics
RED_OUTPUT: |
  FAIL tests/core/observability/crash.test.js
  Error: Failed to load url ../../../src/core/observability/emit/crash.js ... Does the file exist?
  Test Files 1 failed (1) — module absent; expected RED.
VERIFICATION:
  command: npx vitest run tests/core/observability/crash.test.js
  result: 11 pass / 0 fail
  output_excerpt: |
    ✓ tests/core/observability/crash.test.js (11 tests) 2484ms
  output_excerpt: |
    ✓ tests/core/observability/crash.test.js (11 tests)
    22/23 files pass; FAIL rollout.test.js ×2:
      - "recorder+projector ... hook suite unaffected" — nested `yarn vitest run tests/core/permissionPolicy.test.js` exits 1 because the worktree lacks node_modules/.bin ("Command \"vitest\" not found"; `npx vitest` itself passes 9/9 by resolving the parent repo's install)
      - "npm pack version === ... docs:render:check green" — `yarn docs:render:check` reports DRIFT CLAUDE.md/AGENTS.md (gitignored generated files absent in worktree checkouts)
ISSUES: 2 rollout.test.js failures are worktree-environment gaps (no .bin links, missing gitignored CLAUDE.md/AGENTS.md), NOT regressions — baseline rollout.test.js re-run on main checkout passes 8/8 (verified, 198s), and neither test touches crash code. Suite impact of this task: crash.test.js +11 pass, zero other changes.
HANDOFF_TO_REVIEWER: yes — independent reviewer reruns both Verification Commands; INDEX marked pending_review.
NEXT: ready for review
NOTE: `signal`/`error_kind`/`exit_code`/`codes`/`digest` live in `payload` (sanitizeObserved drops non-allowlisted envelope fields — spec §7's envelope-level `signal|error_kind` cannot survive the write gate; payload placement keeps the same fields under the same names).

## Executor Report (fix round 1)

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:feature-implementer (FixT004, worktree .worktrees/task-004-fix1 @ branch handoff/task-004-fix1)
SUMMARY: Critical — `fatalExit` catch no longer swallows: `process.exit(1)` is unconditional (removed `process.exitCode=1` fallback that left the loop alive; stderr/removeListener failures now still exit). Important — double registration no longer mutual-defers: module-level `liveOrder` tracks handlers per event; the LAST live capture decides fate and `removeAllListeners` strips siblings (Node emits to a snapshot so every capture still writes) before re-kill/exit; foreign delegates still own fate via listenerCount comparison. Filename collisions fixed via shared `fileSeq` per (dir, bootId) — a second registration appends seq instead of overwriting `crash-<boot>-1.json`. `readCrashReports` tiebreak now numeric seq desc (was lexical → 10 sorted before 9).
TEST_PLAN_FOLLOWED: reviewer findings → added regression test per critical + 2 for double-registration + 1 for lexical ordering (4 new tests, 15 total).
FILES_CHANGED:
  - src/core/observability/emit/crash.js: fatalExit unconditional exit; liveOrder/orderAdd/orderRemove/decidesFate shared fate-ownership; fileSeq/nextFileSeq shared filename counter; writeRecord(name) param; numeric-seq sort tiebreak in readCrashReports; header contract updated
  - tests/core/observability/crash.test.js: 4 regression tests; childArgs hoisted to module scope for reuse
TESTS_ADDED:
  - tests/core/observability/crash.test.js: fatal-stderr-failure exits (STILL ALIVE repro), double-registration SIGTERM kills + 2 distinct files, double-registration uncaughtException exits 1 + print, readCrashReports seq tiebreak 10>9>2
RED_OUTPUT: |
  × fatal stderr failure → Error: STILL ALIVE (8s timeout, process hung)
  × double reg SIGTERM → Error: STILL ALIVE — mutual defer
  × double reg uncaught → exit code 0, expected 1 (mutual defer swallowed fatal)
  × readCrashReports → [9,2,10] expected [10,9,2]
VERIFICATION:
  command: npx vitest run tests/core/observability/crash.test.js
  result: 15 pass / 0 fail
  output_excerpt: |
    ✓ tests/core/observability/crash.test.js (15 tests) 3912ms
  command: npx vitest run tests/core/observability
  result: 561 pass / 2 fail
  output_excerpt: |
    FAIL rollout.test.js ×2 — identical pre-existing worktree-env failures as
    baseline report (nested `yarn vitest` missing .bin; docs:render:check
    drift on gitignored CLAUDE.md/AGENTS.md). Neither touches crash code.
ISSUES: none beyond the 2 known worktree-env rollout failures (unchanged from round 0).
HANDOFF_TO_REVIEWER: yes — fix round complete, new tests green.
NEXT: ready for re-review
NOTE: removeAllListeners on signal path strips foreign delegates too ONLY when none survive the count check — a surviving foreign listener (count > ours) still owns fate, so the delegate test (exit 42) stays green.

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: npx vitest run tests/core/observability/crash.test.js
  result: 15 pass / 0 fail
  command: npx vitest run tests/core/observability
  result: 568 pass / 1 fail (rollout.test.js release:verify parity — verified pre-existing/unrelated: chain runs docContracts (now green post-95d3a392), test:release-core (5 non-observability pre-existing failures), npm pack parity; package.json 3.0.12 vs tag v3.0.8 pending TASK-018. crash.js not in failure path; all 15 crash tests green.)
TEST_PLAN_COVERAGE: all-followed — 4 regression tests added (STILL ALIVE fatal-exit, double-reg SIGTERM, double-reg uncaught, seq tiebreak 10>9>2); RED_OUTPUT shows real failing output.
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/core/observability/emit/crash.js:~270 (pruneCrashes) — files matching crash-*.json without a numeric seq get seq=MAX_SAFE_INTEGER: counted against MAX_CRASH_FILES yet never evicted, so forged seq-less names can permanently displace real crash records. Either exclude non-conforming names from cap accounting or document the foreign-file-preservation intent.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Executor==reviewer model (devin/swe-2) permitted under PLAN.md Model-Tier Guard Override (single-model host, human-approved, on record since C52); independence kept via fresh rerun — all 4 round-0 findings verified fixed in source (fatalExit unconditional exit, liveOrder last-registered decides fate, shared fileSeq per (dir,boot), numeric seq tiebreak). Process note: round-0 verdict block was not appended to this file (INDEX carried changes_requested) — keep appending verdicts per contract.
