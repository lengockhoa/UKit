# CHANGELOG archive — 5.2.16 to 5.2.20

## 5.2.20 - 2026-12-09

### Features
- Mission dispatch hook (`mission/hooks.mjs` `dispatchStep`, PreToolUse on Claude Code / omp `task` batches / Codex `ukit mission dispatch`) now applies the fix-loop lane escalation persisted on the session's route state (`routeSummary.escalatedLane`) to the dispatch of the looping work only. All of these must hold: `routing.escalation.stage` is `canary` or `default` (shadow/off never change an action); the route state is this session's own committed record; the escalation lease is active (attempts left, TTL not passed); the dispatch's own router lane equals the lane that escalated (`lease.baseLane`), so an unrelated dispatch in the same session keeps its lane; the lane is never `review-release`/`informational`; the escalated lane is a known contract lane (never `blocked`). The tier is never lowered. The dispatch event records the new lane and the reason `lane <base>-><escalated> fix-loop: …`. Fail-open: any error keeps the router lane.
- `compactRouteSummary` now persists `escalationLease` with the escalation fields, so a reader of `skill-router-state.json` can tell a live escalation from a spent one.

### V5 trace
- V5-03 #500 done: decision → escalation → receipt → production dispatch hook is covered by `tests/mission/v5EscalatedLaneDispatch.test.js` (11 cases: default and canary positives; shadow, blocked, other session, unrelated lane, review, expired/spent/missing lease and incomplete publication negatives; removing the wiring, the lease check, the lane-scope check or the review guard each fails a case), and the live bench now drives the hook path (`gpt-6-luna` answered `find-cause`; evidence `docs/release/evidence/v5-03-live-decision-trace-hook-2026-12-09.json`).

## 5.2.19 - 2026-12-09

### Fixes
- Mission graph load (every prompt capture, TodoWrite sync and pre-compact) now reads only the journal events after the graph snapshot instead of the whole journal. It uses the tail only when it anchors at the snapshot event (same sequence and event id) and has no gaps, and falls back to the full read otherwise; the snapshot now records the anchor event id. On a 2 GB, 8.2M-event mission the load drops from 14.1 s / +3.8 GB RSS (full read) to 2.4 s / +509 MB (tail read), both measured in the same run (`docs/release/evidence/v5-03-lifecycle-metrics-2026-12-09.json`, m449).

### V5 trace
- V5-03 #500: one real fix-loop decision traced live (`gpt-6-luna` via the UNIC gateway → `find-cause` escalation → decisions.tsv receipt → dispatch with lane + reason → completed), plus a focused regression test. Still partial: the lane is passed to the dispatch by the test/bench; the production dispatch hook does not yet consume `escalatedLane`.
- V5-03 444/445/446/449/456: lifecycle metrics measured from the real mission journal, decisions.tsv and 188 transcripts (`scripts/bench/v5-03-lifecycle-metrics.mjs`).
- V5-03 494-498: Vietnamese final report `docs/release/v5-final-report-vi.md`. It states honestly that the route stage is still shadow, so no model decision changed an action on real data.
- V5-04 321-340 and 381-420 audited per id against the existing tests (17 covered, 39 partial, 4 with no test).

## 5.2.18 - 2026-12-09

### UVE evidence safety (repo-wide review, requirement 481)
- Full `test-batches run` freezes every file's evidence key before execution; a file whose inputs change during the run gets no cached evidence.
- A run whose verdict is `UNSAFE` (guarded path changed) never records pass evidence, in both full and `--changed` modes.
- A batch whose runner exits non-zero while every reported test passed (vitest unhandled error, jest teardown/coverage threshold) is now `FAIL`, never `PASS`.
- `run --changed` commits the native impact checkpoint only when the git changed-file set after the run equals the planned one, so a file edited mid-run outside the plan cannot be persisted as verified.
- Known limits (documented, unchanged): environment-variable values are not part of the evidence key; `uve-preflight.mjs` ships without a production caller.

### Fixes
- The episode CLI version probe now waits 5s instead of 2s, so a loaded host no longer times out the probe and accepts a PATH `ukit` that is older than the project runtime.
- The handoff same-session race test waits for its marker by condition instead of a fixed 2s sleep.

### V5 trace
- V5-03 421-500 re-audited against real evidence; V5-04 301-320 host-lane probe recorded (7 lanes launched, 5 proven overlapping; eight-way proof not met).

## 5.2.17 - 2026-12-09

### UVE benchmarks (requirements 774, 780, 795)
- 774: N=1 coordinator baseline (`docs/release/evidence/uve-coordinator-contention-n1-2026-12-09.json`, 5 reps): 8040 ms uncontrolled vs 7958 ms coordinated median, 0 failures; lease overhead is within noise. Completes the 1/2/3/4-session series.
- 780: new `scripts/bench/uve-affinity-arms.mjs` (plain vitest vs file isolation vs fixture affinity, interleaved, 3 reps; `uve-affinity-arms-2026-12-09.json`): plain vitest 2.7 s, file isolation 15.0 s, fixture affinity 15.1 s on a 2000-case synthetic project. Fresh-process batching buys isolation and accounting, not speed, on small fast suites; affinity shows no measurable gain there.
- 795: new `scripts/bench/release-wall-vs-cpu.mjs` measures release critical-path wall time (`/usr/bin/time` real + per-phase timeline from result.json) separately from total CPU-seconds (user+sys of the reaped tree); artifact `release-wall-vs-cpu-2026-12-09.json`: one passing release:verify took 449 s wall and 2195 CPU-seconds (cpu/wall 4.88, phase overlap 2.83).

## 5.2.16 - 2026-12-09

### UVE flaky-test policy (requirements 351-354)
- `test-batches` now reports tests that passed only on a retry (vitest/jest `retry`: a passed test with recorded failure messages) in `summary.flaky` and a FLAKY summary line, separate from the clean counts. A retried pass is never recorded as UVE evidence or learned into the coverage map (`evidenceOk` = `fileOk` and not flaky). Real failures still fail the run; there is no quarantine mechanism. Tests: `tests/index/uve/uveFlakyPolicy.test.js`.

### UVE security (requirements 421-440)
- New `docs/release/uve-threat-model.md` (assets, trust boundaries, mitigations with code + test refs, residual risks) and adversarial suite `tests/index/uve/uveAdversarial.test.js`: prompt injection in source/test text, forged and corrupted evidence, cross-project reuse, secret-like env values, symlinked stores, interleaved writers, foreign-platform artifacts. Known residual: `writeGate`/ledger lack a symlink check (it.todo).
- UVE safety-policy suite (`tests/index/uve/uveSafetyPolicy.test.js`: lockfile forces all, auth change without native proof never skipped, exported-module and schema expansion, rename never falsely cached (history not carried), semantic lane never upgrades authority) and `tests/release/nativeTargetVerifiedClaims.test.js` (no native target advertised verified without evidence, UVE 765).
- New tests: `tests/index/uve/uveDiscoveryConfig.test.js` (widening/narrowing the vitest include never drops a test from accounting; config change forces all required, UVE 789) and `tests/index/uve/uveConcurrentRuns.test.js` (two racing `run --changed` controllers: honest verdicts, only integrity-valid evidence, failures never masked, UVE 772).
- V5 trace: UVE 341-360, 421-440, 741-770 and 771-800 tracked per requirement (349, 355, 755, 773, 794 kept partial with explicit gaps); V5-04 A24 worker comparison and UVE 461-480 evidence added.
