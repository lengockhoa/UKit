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

