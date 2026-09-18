# TASK-008 — Host driver core + fake-host failure-mode tests (roadmap PT-05, offline)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (PT-05), §3

## Goal

Build the benchmark run driver: spawns a host adapter's command as argv (never a shell string), enforces timeouts with child reaping, captures raw output, and records outcomes through the protocol module. Claude Code / omp adapters ship as thin config objects whose real CLI probing is deferred; failure handling is proven offline against fake hosts that emit controlled bad behavior.

## Target Files

- `tests/benchmarks/solution-discipline/drivers.mjs` — (new) `runArm` + `claudeCodeAdapter`/`ompAdapter` config objects (untested against real CLIs this cycle — marked as such in code)
- `tests/benchmarks/solutionDisciplineDrivers.test.js` — (new) fake-host failure-mode matrix
- `tests/benchmarks/solution-discipline/fake-hosts/` — (new dir) tiny node scripts emitting: well-formed events; nonzero exit; hang (timeout); non-JSON line; double usage (per-turn + cumulative); missing terminal event

## Progress

<!-- Append milestone entries per the fixed format; see template comment. -->

- 2026-09-14T01:01:08+0700 · milestone: drivers-core+fake-hosts GREEN · last-green: `yarn vitest run tests/benchmarks/solutionDisciplineDrivers.test.js tests/benchmarks/solutionDisciplineProtocol.test.js` = 18/18 pass · files: tests/benchmarks/solution-discipline/drivers.mjs, tests/benchmarks/solutionDisciplineDrivers.test.js, tests/benchmarks/solution-discipline/fake-hosts/good.mjs, tests/benchmarks/solution-discipline/fake-hosts/fail.mjs, tests/benchmarks/solution-discipline/fake-hosts/hang.mjs, tests/benchmarks/solution-discipline/fake-hosts/garbage.mjs, tests/benchmarks/solution-discipline/fake-hosts/double-usage.mjs, tests/benchmarks/solution-discipline/fake-hosts/no-final.mjs · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | well-formed run | `runArm({hostAdapter, workspaceDir, timeoutMs})` resolves; record passes `validateRecord` ok:true; raw stdout preserved on the result | fake-hosts/good.mjs event stream |
| 2 | edge (process failure) | nonzero exit → error outcome, child reaped | outcome `infrastructure-error` (exit≠0, not silently retried); child 'exit' observed (no dangling handle); raw stderr retained | fake-hosts/fail.mjs |
| 3 | edge (timeout) | hang → killed at deadline | process killed at `timeoutMs`, outcome `timeout`, partial output kept | fake-hosts/hang.mjs |
| 4 | edge (malformed data) | non-JSON line never becomes a pass | event parse failure → record flagged invalid (`validateRecord` ok:false), outcome not `success` | fake-hosts/garbage.mjs |
| 5 | edge (double count) | usage emitted twice counted once | per-turn events + final cumulative summary → normalized total counted once (protocol accounting) | fake-hosts/double-usage.mjs |
| 6 | edge (missing terminal) | stream ends without terminal event | outcome `incomplete` | fake-hosts/no-final.mjs |
| 7 | edge (argv safety) | shell-string commands rejected | `runArm` throws when given a command string (argv array only — user text never shell-concatenated) | API contract |

## Test Files

- `tests/benchmarks/solutionDisciplineDrivers.test.js` — contains tests 1–7 (real child processes via `node:child_process`; short timeouts ≤2s; temp workspaces cleaned up).

## Verification Commands

```bash
yarn vitest run tests/benchmarks/solutionDisciplineDrivers.test.js tests/benchmarks/solutionDisciplineProtocol.test.js
```

No lint/typecheck script exists in this repo (see PLAN §5) — N/A.

## Acceptance Criteria

- [ ] RED captured, GREEN after implementation.
- [ ] `runArm({ command: string[], args?: string[], workspaceDir, timeoutMs })` — argv array only; child reaped on all paths (exit/kill); raw stdout/stderr retained for forensics; no silent retry.
- [ ] Every driver record passes `validateRecord` (protocol conformance); double-count and missing-usage semantics inherited from protocol, not re-implemented.
- [ ] No network, no real Claude/omp invocation, no bypassPermissions assumptions; adapters carry a code comment that real CLI flags are UNVERIFIED until the pilot cycle.
- [ ] Fake hosts live under the fixtures dir, are harmless node scripts, and are excluded from packaging by `tests/` placement.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-002 (drivers.mjs imports `validateRecord`/`normalizeUsage` from `./protocol.mjs`)

## Interfaces

- Consumes: `validateRecord`, `normalizeUsage` from `tests/benchmarks/solution-discipline/protocol.mjs` (TASK-002, signatures binding).
- Produces: `runArm({ command, args, workspaceDir, timeoutMs }) → Promise<{ record, raw }>`; `claudeCodeAdapter`, `ompAdapter` config objects (command placeholders, real invocation deferred to the funded pilot). The pilot cycle builds real-host probing on this seam.

---

## Discussion

### 2026-09-13 · planner · bao-opus
Roadmap PT-05's real-host work (CLI flag verification, contamination sentinel in a fake global config, per-arm isolation) needs live CLIs and is deferred with the pilot; what survives offline is exactly the failure-mode matrix above, which is where past benchmark harnesses actually break (roadmap §2.2 contamination + usage accounting lessons). Contamination sentinel detection is noted in the PROPOSAL for the pilot cycle, not built blind here.

---

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: |
  FAIL tests/benchmarks/solutionDisciplineDrivers.test.js > ... > maps a missing terminal event to incomplete
  Error: drivers.mjs not implemented
   ❯ Module.runArm tests/benchmarks/solution-discipline/drivers.mjs:3:9
  Test Files  1 failed (1)
       Tests  8 failed (8)
  Duration  241ms
  error Command failed with exit code 1.
Verification Output: |
  $ yarn vitest run tests/benchmarks/solutionDisciplineDrivers.test.js tests/benchmarks/solutionDisciplineProtocol.test.js
   ✓ tests/benchmarks/solutionDisciplineProtocol.test.js (10 tests) 3ms
   ✓ tests/benchmarks/solutionDisciplineDrivers.test.js (8 tests) 457ms
   Test Files  2 passed (2)
        Tests  18 passed (18)
Status: PASS
Note: 7 failure modes covered; argv safety rejects shell strings synchronously before spawn. Adapters carry realCliVerified:false and argvForRun() throws — real flags deferred to the pilot, none invented. Malformed stream maps to out-of-enum outcome so validateRecord returns ok:false (never a silent pass). No protocol/fixture files modified; no network/model calls. Real-host CLI probing is a pilot-cycle blocker, not an offline one.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: bao-opus (bound to handoff.reviewer.model = unic-smart, the smart/opus tier alias)
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
  command: yarn vitest run tests/benchmarks/solutionDisciplineDrivers.test.js tests/benchmarks/solutionDisciplineProtocol.test.js
  result: 18 pass / 0 fail (plus 2 repeat runs of the drivers suite, 8/8 each — timing/reap assertions stable)
TEST_PLAN_COVERAGE: all-followed — §4 cases 1–7 all present with real expect() assertions + extra adapter-honesty test; RED_OUTPUT contains genuine failing output (8 failed, exit 1); ≥2 edge kinds satisfied (6 edge cases)
FINDINGS:
  critical: none
  important: none
  minor:
    - tests/benchmarks/solution-discipline/drivers.mjs:243-248 — `chunk.toString()` on Buffer chunks can split a multi-byte UTF-8 char across the 64KB chunk boundary, corrupting forensic stdout and potentially misflagging a well-formed stream as malformed-output. One-line fix (`child.stdout.setEncoding('utf8')`); unreachable with the shipped ASCII fake hosts, but worth fixing when the pilot wires real hosts.
    - tests/benchmarks/solution-discipline/drivers.mjs:68-77 — `emptyBuckets()`/`finalize()` duplicate protocol.mjs's internal (unexported) `emptyBuckets`/`finalizeBuckets` with the same semantics (total excludes reasoning). Reuse would require writing TASK-002's file, which wave ownership forbids, so the local accumulator is acceptable; note it for a future shared export.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Outcome-priority ordering (timeout > malformed > nonzero-exit > incomplete > claimed terminal) correctly keeps fail.mjs's claimed success from masking its exit 3, and cumulative-wins keeps double-usage at 21 not 42. Adapters honestly carry realCliVerified:false with throwing argvForRun per the offline-only contract.
