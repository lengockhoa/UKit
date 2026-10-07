# TASK-005 — Incremental transcript-boundary probe in the hard-cap gate (BUG-5)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (TASK-005 row), §3 (BUG-5), §4
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 (BUG-5 evidence), §5 FR-005, §7, §8, §10, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`syncCompactPressureStateWithTranscript` re-reads the last 4 MB of the session transcript
whenever its probe is older than `TRANSCRIPT_BOUNDARY_PROBE_TTL_MS = 2_000`, and the caller
(`context-hardcap-gate.sh:235-245`) then takes the pressure lock and rewrites
`compact-pressure.json` (72–112 KB). Measured: only 313 of 5,890 gated PreToolUse gaps (5.3 %)
are under 2 s (p50 10.9 s), so ~95 % of Edit/Write/Bash calls pay the 4 MB scan (6–10 ms warm;
transcripts reach 84 MB) plus the rewrite. Make the probe incremental on bytes already scanned
and persist only on meaningful change, while still detecting a new `compact_boundary` on the
very next call.

## Target Files

- `template_project/.claude/ukit/runtime/compact-threshold.mjs` — new export `scanCompactBoundary` (SPEC FR-005); `detectLatestCompactBoundaryAt` (:574) delegates and keeps its number return; `normalizeTranscriptProbe` (:560) accepts optional `scannedSize` (finite ≥ 0, else `null`); `syncCompactPressureStateWithTranscript` (:619) implements the reuse / delta / full-rescan / persist rules and the new `persistDeltaBytes = 256 * 1024` option. `context-hardcap-gate.sh` is unchanged (it already persists only when `reset || probed`).
- `tests/hooks/transcriptProbeIncremental.test.js` (new).
- Installed twin (gitignored, copy only): `.claude/ukit/runtime/compact-threshold.mjs`.

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `unchanged transcript size past the TTL → no read and probed false` | second call at `now = t0 + 60_000` returns `probed: false`, `reset: false`, same `boundaryAt`; a `vi.spyOn(fs.promises, 'open')` (or the module's `fs` import) records **0** opens on the second call. RED on pre-fix code (`probed: true`, 1 open) | 1 MB JSONL transcript in a tmp dir with one `{"type":"system","subtype":"compact_boundary","timestamp":"<t-1h ISO>"}` line; first call at `t0` with no probe; second call passes the first call's `state` |
| 2 | unit (happy) | `a boundary appended after the last probe is detected on the next call by scanning only the delta` | `reset: true`, `state.lastCompactBoundaryAt === Date.parse(newTs)`; bytes read on that call ≤ appended length + 1 (assert via `scanCompactBoundary` return `scannedSize - fromOffset`, or a read spy) | state from case 1 first call, then append 2 lines incl. a new boundary with `timestamp` > accounted |
| 3 | edge (truncation) | `transcript smaller than scannedSize triggers a full tail rescan` | `probed: true`; `boundaryAt` comes from the new content (0 if none) | rewrite the file shorter with no boundary |
| 4 | edge (legacy record) | `a probe without scannedSize does one full scan then goes incremental` | first call `probed: true` and `state.transcriptBoundaryProbe.scannedSize === fileSize`; next same-size call `probed: false` | `rawState.transcriptBoundaryProbe = { path, checkedAt: t0, boundaryAt: 0 }` (old shape) |
| 5 | edge (partial line) | `a trailing line without newline is not counted as scanned and a boundary completed later is detected` | after writing `{"type":"system","subtype":"compact_b` (no `\n`): `scannedSize` = offset just after the previous `\n`; after completing the line + `\n`: `reset: true` | tmp transcript |
| 6 | edge (path change) | `a different transcript path forces a full scan` | `probed: true`, boundary from the new file | second call with another file |
| 7 | unit (persist threshold) | `growth below persistDeltaBytes without a new boundary returns probed false; at/above it returns probed true` | append 1 KB → `probed: false`; append 300 KB → `probed: true` | default `persistDeltaBytes` |
| 8 | edge (missing file) | `missing transcript returns reset false and never throws` | `{ reset: false }`, `boundaryAt` 0 | non-existent path |

## Test Files

- `tests/hooks/transcriptProbeIncremental.test.js` (new) — import from `../../template_project/.claude/ukit/runtime/compact-threshold.mjs` like `tests/hooks/compactThresholdHook.test.js`; vitest, tmp dirs via `fs.mkdtempSync(os.tmpdir())` with `afterEach` cleanup; inject `now`.

## Verification Commands

```bash
yarn vitest run tests/hooks/transcriptProbeIncremental.test.js tests/hooks/contextHardcapGate.test.js tests/hooks/compactThresholdHook.test.js tests/hooks/c23LaneAFixes.test.js tests/core/compactRuntimeParity.test.js tests/core/compactThreshold.test.js tests/hooks/contextWindowGuard.test.js
cp template_project/.claude/ukit/runtime/compact-threshold.mjs .claude/ukit/runtime/compact-threshold.mjs && cmp template_project/.claude/ukit/runtime/compact-threshold.mjs .claude/ukit/runtime/compact-threshold.mjs
```

No lint/typecheck script exists in `package.json` (stated, not omitted).

## Acceptance Criteria

- [ ] All Test Cases pass; case 1 RED output on pre-fix code captured in the Executor Report.
- [ ] Reset semantics unchanged: a boundary newer than `lastCompactBoundaryAt` resets exactly once (existing `contextHardcapGate` / `c23LaneAFixes` suites green unmodified).
- [ ] `detectLatestCompactBoundaryAt` signature and number return unchanged; `BOUNDARY_TAIL_BYTES` (4 MB) unchanged.
- [ ] `src/core/compact/threshold.js` untouched; `tests/core/compactRuntimeParity.test.js` green.
- [ ] Installed twin `cmp` exits 0.

## Dependencies

- none

## Interfaces

- Consumes: (none)
- Produces: `scanCompactBoundary(transcriptPath, { tailBytes = BOUNDARY_TAIL_BYTES, fromOffset = 0 } = {}) → Promise<{ boundaryAt: number, scannedSize: number, size: number }>`; `syncCompactPressureStateWithTranscript(rawState, config, transcriptPath, { now, probeTtlMs, persistDeltaBytes = 262144 }) → Promise<{ state, reset: boolean, probed: boolean }>`; probe record `{ path, checkedAt, boundaryAt, scannedSize }` where `persisted` comparison uses the `scannedSize` of the probe passed in via `rawState`.

---

## Discussion

### 2026-10-06 · planner · claude-opus-5-5
- Delta reads must handle a boundary line split across scans: because `scannedSize` stops at the last `\n`, the next delta starts at a line start — no line can be split. When the read starts at `size - tailBytes` (delta larger than tail), drop the leading partial line exactly as today.
- Keep the TTL fast path (`now - checkedAt < probeTtlMs` and same path → reuse, no stat) — it is still the cheapest case.
- When `probed: false` the returned `state` still carries the updated in-memory probe (new `scannedSize`, `boundaryAt`), but the gate will not persist it; the next process re-reads the delta from the last **persisted** `scannedSize`, bounded by `persistDeltaBytes` + one call's growth, and capped by `tailBytes`.
- Evidence: transcripts in `~/.claude/projects/-Volumes-KHOA-EXTENAL-WORKING-PROJECT-WORKING-UKit/` reach 84 MB; gate 100–109 ms without transcript vs 111–127 ms with it.



## Executor Report
EXECUTOR_TOOL: Claude Code
EXECUTOR_MODEL: claude-sonnet-5-5
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: (pre-fix code, `yarn vitest run tests/hooks/transcriptProbeIncremental.test.js`; 6 failed / 2 passed. Case 1 regression fails with `expected true to be false` on `probed`.)
```
yarn run v1.22.22
$ /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-005/node_modules/.bin/vitest run tests/hooks/transcriptProbeIncremental.test.js
 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-005
 ❯ tests/hooks/transcriptProbeIncremental.test.js (8 tests | 6 failed) 19ms
   × incremental transcript boundary probe (FR-005) > unchanged transcript size past the TTL → no read and probed false 10ms
     → expected true to be false // Object.is equality
   × incremental transcript boundary probe (FR-005) > a boundary appended after the last probe is detected on the next call by scanning only the delta 3ms
     → expected undefined to be 1048677 // Object.is equality
   × incremental transcript boundary probe (FR-005) > transcript smaller than scannedSize triggers a full tail rescan 2ms
     → expected undefined to be 8244 // Object.is equality
   × incremental transcript boundary probe (FR-005) > a probe without scannedSize does one full scan then goes incremental 1ms
     → expected undefined to be 32976 // Object.is equality
   × incremental transcript boundary probe (FR-005) > a trailing line without newline is not counted as scanned and a boundary completed later is detected 1ms
     → expected undefined to be 4122 // Object.is equality
   × incremental transcript boundary probe (FR-005) > growth below persistDeltaBytes without a new boundary returns probed false; at/above it returns probed true 1ms
     → expected true to be false // Object.is equality
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 6 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  tests/hooks/transcriptProbeIncremental.test.js > incremental transcript boundary probe (FR-005) > unchanged transcript size past the TTL → no read and probed false
AssertionError: expected true to be false // Object.is equality
- Expected
+ Received
- false
+ true
 ❯ tests/hooks/transcriptProbeIncremental.test.js:45:27
     43|     const openSpy = vi.spyOn(fsp, 'open');
     44|     const second = await sync(first.state, file, { now: T0 + 60_000 });
     45|     expect(second.probed).toBe(false);
       |                           ^
     46|     expect(second.reset).toBe(false);
     47|     expect(second.state.transcriptBoundaryProbe.boundaryAt).toBe(bound…
⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/6]⎯
 FAIL  tests/hooks/transcriptProbeIncremental.test.js > incremental transcript boundary probe (FR-005) > a boundary appended after the last probe is detected on the next call by scanning only the delta
AssertionError: expected undefined to be 1048677 // Object.is equality
- Expected: 
1048677
+ Received: 
undefined
 ❯ tests/hooks/transcriptProbeIncremental.test.js:56:24
     54|     const first = await sync({}, file);
     55|     const fromOffset = first.state.transcriptBoundaryProbe.scannedSize;
```
Verification Output:
```
$ yarn vitest run tests/hooks/transcriptProbeIncremental.test.js tests/hooks/contextHardcapGate.test.js tests/hooks/compactThresholdHook.test.js tests/hooks/c23LaneAFixes.test.js tests/core/compactRuntimeParity.test.js tests/core/compactThreshold.test.js tests/hooks/contextWindowGuard.test.js
 Test Files  7 passed (7)
      Tests  146 passed (146)
$ cp template_project/.claude/ukit/runtime/compact-threshold.mjs .claude/ukit/runtime/compact-threshold.mjs && cmp ...
cmp exit 0
```
(First run before copying the gitignored hook twins .claude/hooks/context-hardcap-gate.sh and context-window-guard.sh into the fresh worktree: 2 mirror-parity tests failed with ENOENT only because the twins were absent; after the cp they pass, 146/146.)
Status: PASS
Note: Files changed: template_project/.claude/ukit/runtime/compact-threshold.mjs, tests/hooks/transcriptProbeIncremental.test.js. `scanCompactBoundary` throws on stat/open/read failure (non-file/empty returns zeros); `detectLatestCompactBoundaryAt` and `syncCompactPressureStateWithTranscript` catch. persistedScannedSize = previousProbe.scannedSize from rawState (reviewer note 4). Stat-failure on same path returns probed false (new path: true). Milestone commits on handoff/task-005.

## Executor Report (fix round 1)
EXECUTOR_TOOL: Claude Code
EXECUTOR_MODEL: claude-sonnet-5-5
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: (current code, `yarn vitest run tests/hooks/transcriptProbeIncremental.test.js`; 3 failed / 15 passed)
```
 ❯ tests/hooks/transcriptProbeIncremental.test.js (18 tests | 3 failed)
   × ... > persisted scannedSize fractional 100.5 still detects a newly appended compact_boundary
     → expected false to be true // Object.is equality
   × ... > an incremental read that throws falls back to one full scan and still detects the new boundary
     → expected "open" to be called 2 times, but got 1 times
   × ... > a transcript replaced by a larger file with different content is fully rescanned
     → expected false to be true // Object.is equality
```
(-1, NaN, numeric string, null, Infinity and scannedSize > file size already passed on the old code: the old Number.isFinite/>=0 check plus the `size < scannedSize` branch covered them; kept as regression guards. Only the fractional/throwing/replaced-file paths were RED.)
Fix: `normalizeTranscriptProbe` and `scanCompactBoundary` accept only Number.isSafeInteger offsets >= 0; `syncCompactPressureStateWithTranscript` now retries ONE full scan (fromOffset 0, probed:true, probe self-heals) whenever the incremental path throws or yields no result, and only falls back to previous boundary / probed:!samePath if the full scan fails too; minor finding fixed trivially: a delta scan whose byte before scannedSize is not `\n` (file replaced at same path by a larger one) rescans from 0. Double-stat perf minor left alone.
Verification Output:
```
$ yarn vitest run tests/hooks/transcriptProbeIncremental.test.js tests/hooks/contextHardcapGate.test.js tests/hooks/compactThresholdHook.test.js tests/hooks/c23LaneAFixes.test.js tests/core/compactRuntimeParity.test.js tests/core/compactThreshold.test.js tests/hooks/contextWindowGuard.test.js
 Test Files  7 passed (7)
      Tests  156 passed (156)
$ cp template_project/.claude/ukit/runtime/compact-threshold.mjs .claude/ukit/runtime/compact-threshold.mjs && cmp ...
cmp exit 0
```
(Gitignored twins .claude/hooks/context-hardcap-gate.sh, context-window-guard.sh and the runtime twin were copied into the worktree first; they stay ignored.)
Status: PASS
Note: Files changed: template_project/.claude/ukit/runtime/compact-threshold.mjs, tests/hooks/transcriptProbeIncremental.test.js (+10 tests). Milestone commits on handoff/task-005.

## Reviewer Verdict (re-review, fix round 1)
VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-5-5 (config handoff.reviewer.model = unic-smart)
EXECUTOR_MODEL: claude-sonnet-5-5 (differs - isolation OK)
PANEL_MEMBER: -
VERIFICATION_RERUN:
  command: task §Verification Commands (7 vitest files + cp/cmp runtime twin)
  result: PASS - 7 files / 156 tests pass; cmp exit 0
TEST_PLAN_COVERAGE: all-followed (cases 1-8 + 10 fix-round regression tests; fix-round RED_OUTPUT is real assertion output)
PRIOR BLOCKER: fixed - normalizeTranscriptProbe (compact-threshold.mjs:571) and scanCompactBoundary (:599) accept only Number.isSafeInteger >= 0 offsets; any incremental throw retries one full scan (:726-745), probed:true, probe self-heals.
INDEPENDENT CHECK: differential fuzz (8 seeds x 2400 steps; gate-persist semantics reset||probed) of sync vs full re-read over appends, partial lines, >4MB appends, truncation, random replacement, corrupt scannedSize (100.5/-1/NaN/'1024'/null/Infinity/1e12/0/7), concurrent append between the two stats -> 0 decision mismatches (concurrent append detected on the next call).
FINDINGS:
  critical: none
  important: none
  minor:
    - template_project/.claude/ukit/runtime/compact-threshold.mjs:615 - same-path replacement guard only checks byte at scannedSize-1; a larger replacement file with '\n' at that byte and a new compact_boundary before the old offset is never detected (reproduced: incremental reset=false, full read reset=true). Not a real Claude Code flow (append-only JSONL, new session = new path; PreCompact is primary), so non-blocking.
    - compact-threshold.mjs:704+594 - incremental path stats twice per grown-file call (carried from round 0, left by executor); perf-only.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Round-0 TASK-005 Reviewer Verdict block was not found on disk in this file (only Executor Reports); blocker taken from the orchestrator brief. src/core/compact/threshold.js and context-hardcap-gate.sh untouched; detectLatestCompactBoundaryAt signature + BOUNDARY_TAIL_BYTES unchanged.
