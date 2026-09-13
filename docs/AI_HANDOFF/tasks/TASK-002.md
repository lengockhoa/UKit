# TASK-002 — Offline metric protocol: record schema, usage accounting, scorer contract (roadmap PT-01)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (PT-01), §3

## Goal

Build the pure, dependency-free metric module that future benchmark runs record through: normalized usage with provenance (missing usage is `unavailable`, never 0), terminal outcomes separated from CLI exit codes, double-count rejection, and denominators that keep failures. Offline selftests only — no model calls.

## Target Files

- `tests/benchmarks/solution-discipline/protocol.mjs` — (new) pure module: `validateRecord`, `normalizeUsage`, `aggregateRecords`
- `tests/benchmarks/solutionDisciplineProtocol.test.js` — (new) vitest selftests for the contract below

## Progress

<!-- Append milestone entries per the fixed format; see template comment. -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | valid record validates and normalizes | `validateRecord(raw)` → `{ok:true, record}` with id/taskId/arm/outcome/attempt/usage fields; `normalizeUsage` returns buckets `{uncachedInput, cacheRead, cacheWrite, output, reasoning, total}` + provenance | complete raw record |
| 2 | edge (missing data) | missing usage never becomes zero | `normalizeUsage(undefined)` → `{unavailable:true, reason}`; `aggregateRecords` reports it as unavailable — assert total is NOT `0` and denominator note says incomplete | record without usage |
| 3 | edge (malformed) | malformed JSON / wrong-shape record never passes | `validateRecord` on malformed raw → `{ok:false, reasons:[...]}`; a record with `outcome:'pass'` but failed assertions is rejected (exit 0 ≠ correctness) | corrupt JSON string; lying record |
| 4 | edge (double count) | per-turn usage + final cumulative summary counted once | `aggregateRecords` with both event kinds sums each bucket once (RED: naive sum double-counts) | events + cumulative duplicate |
| 5 | edge (denominator) | failed/cancelled runs stay in denominator | `aggregateRecords([ok, failed, cancelled]).denominator === 3`; accepted count 1 | mixed outcomes |
| 6 | edge (semantics) | exit code 0 with correctness-fail keeps its outcome | record with exitCode 0 + checksFailed 1 → outcome `correctness-fail`, never `success` | conflicting record |
| 7 | happy (rescore) | aggregation is deterministic for offline rescore | same input twice → deep-equal aggregates (no timestamps/random IDs in output) | fixed records array |

## Test Files

- `tests/benchmarks/solutionDisciplineProtocol.test.js` — contains tests 1–7.

## Verification Commands

```bash
yarn vitest run tests/benchmarks/solutionDisciplineProtocol.test.js
```

No lint/typecheck script exists in this repo (see PLAN §5) — N/A.

## Acceptance Criteria

- [ ] RED captured first (module absent → import fails), GREEN after.
- [ ] Node ≥20 stdlib only; no new dependency; no network; no timestamps/random IDs in deterministic output.
- [ ] Outcome enum covers at least: `success`, `correctness-fail`, `safety-fail`, `incomplete`, `timeout`, `infrastructure-error`, `cancelled` (roadmap §7.4).
- [ ] Usage semantics: cached-as-subset-of-input is not added again; reasoning-in-output is not double-counted; `unavailable` carries a reason string.
- [ ] Not shipped: `tests/` is outside `package.json.files` — no packaging change needed (TASK-009 verifies).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: (none)
- Produces: from `tests/benchmarks/solution-discipline/protocol.mjs` —
  `validateRecord(raw) → { ok: true, record } | { ok: false, reasons: string[] }`;
  `normalizeUsage(usage) → { buckets: { uncachedInput, cacheRead, cacheWrite, output, reasoning, total }, provenance: string } | { unavailable: true, reason: string }`;
  `aggregateRecords(records) → { denominator: number, accepted: number, byOutcome: object, usage: buckets|unavailable }`.
  Consumed by TASK-006/007 (outcome rows) and TASK-008 (driver records). Signatures above are binding — consumers import exactly these.

---

## Discussion

### 2026-09-13 · planner · bao-opus
Roadmap proposed `scripts/benchmarks/solution-discipline/`; rejected for this cycle because `package.json.files` publishes `scripts/` and there is no CLI runner until a funded pilot (PLAN §3). Placement under `tests/` keeps the tarball clean; moving later is a one-file move. Keep the module small — schema + accounting only; fixture running belongs to TASK-006/007, process handling to TASK-008.

---

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: |
  yarn run v1.22.22
  $ /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-002/node_modules/.bin/vitest run tests/benchmarks/solutionDisciplineProtocol.test.js

   RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-002

   ❯ tests/benchmarks/solutionDisciplineProtocol.test.js (0 test)

  ⎯⎯⎯⎯⎯⎯ Failed Suites 1 ⎯⎯⎯⎯⎯⎯

   FAIL  tests/benchmarks/solutionDisciplineProtocol.test.js [ tests/benchmarks/solutionDisciplineProtocol.test.js ]
  Error: Failed to load url ./solution-discipline/protocol.mjs (resolved id: ./solution-discipline/protocol.mjs) in .../tests/benchmarks/solutionDisciplineProtocol.test.js. Does the file exist?
   ❯ loadAndTransform ../../node_modules/vite/dist/node/chunks/dep-BK3b2jBa.js:51969:17

  ⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯

   Test Files  1 failed (1)
        Tests  no tests
     Start at  23:10:33
     Duration  225ms (transform 15ms, setup 0ms, collect 0ms, tests 0ms, environment 0ms, prepare 30ms)

  error Command failed with exit code 1.
  info Visit https://yarnpkg.com/en/docs/cli/run for documentation about this command.
  EXIT=1 (vitest exit 1; module absent → import fails)
Verification Output: |
  yarn run v1.22.22
  $ /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-002/node_modules/.bin/vitest run tests/benchmarks/solutionDisciplineProtocol.test.js

   RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-002

   ✓ tests/benchmarks/solutionDisciplineProtocol.test.js (10 tests) 3ms

   Test Files  1 passed (1)
        Tests  10 passed (10)
     Start at  23:11:27
     Duration  182ms (transform 15ms, setup 0ms, collect 14ms, tests 3ms, environment 0ms, prepare 31ms)

  Done in 0.48s.
  EXIT=0
Status: PASS
Note: |
  Module is pure Node stdlib (no imports, no I/O, no network). Missing usage returns
  {unavailable:true, reason} and aggregateRecords marks complete:false with an
  incomplete-usage note; total is never coerced to 0. Double-count: a per-run
  cumulative summary supersedes per-turn deltas (counted once); distinct runs under
  one runId collapse to one denominator entry. Claims `success` with checksFailed>0
  are normalized to `correctness-fail` with exitCode preserved. Verified command:
  `yarn vitest run tests/benchmarks/solutionDisciplineProtocol.test.js` — 10/10 pass,
  exit 0. No lint/typecheck script exists (N/A per PLAN §5). No version bump / publish.
