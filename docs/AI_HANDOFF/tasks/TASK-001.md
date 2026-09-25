# TASK-001 — Observer adapter seam + measured overhead benchmark

- Status: `pending_review`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G2-FR02/FR03/FR05, §4
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Prove the minimal observer seam (an existing owner event → `emit()` → flush →
`readSegments`, zero owner-behavior change, deadline-safe) and produce a real
baseline-vs-instrumented overhead measurement recorded to inventory. Audit
`emit/recorder.js` + `adapters/*` first; new code only for confirmed gaps
(G-a benchmark comparison, G-b observer adapter).

## Target Files

- `src/core/observability/adapters/hookTelemetryAdapter.js` — NEW only if audit confirms no existing seam: `adaptHookTelemetryEvent(event, ctx?) → SemanticRecord|null`
- `src/core/observability/emit/recorder.js` — audit-only; additive gap fix permitted (e.g. missing health counter)
- `src/core/observability/adapters/common.js` — reuse `createAdapterContext`/`emitRecord`; extend only on real gap
- `scripts/bench/recorder-overhead.mjs` — NEW: paired baseline/instrumented runs, `--json` output
- `docs/AI_HANDOFF/inventory/w2-overhead-benchmark.md` — NEW: recorded actual output
- `tests/core/observability/observerAdapter.test.js` — NEW

- `tests/core/observability/recorder.test.js` — extend only on confirmed gap

## Progress

EXECUTOR_REPORT@2026-09-25 — see `## Executor Report` below.

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- Audit findings: `createRecorder` (emit/flush/health incl. `dropped_oldest`,
  `write_failures`) and `adapters/common.js` (`createAdapterContext`,
  `emitRecord`) already complete — no recorder gap fix needed. Confirmed
  gaps: no hook-telemetry observer adapter (G-b) and no paired
  baseline-vs-instrumented bench (G-a). Both implemented.
- RED (before implementation):
  `FAIL tests/core/observability/observerAdapter.test.js`
  `Error: Failed to load url ../../../src/core/observability/adapters/hookTelemetryAdapter.js … Does the file exist?`
- Files added: `src/core/observability/adapters/hookTelemetryAdapter.js`,
  `scripts/bench/recorder-overhead.mjs`,
  `tests/core/observability/observerAdapter.test.js`,
  `docs/AI_HANDOFF/inventory/w2-overhead-benchmark.md`.
  `recorder.test.js` untouched (case 5 covered by observerAdapter test).
- Verify: `yarn vitest run observerAdapter.test.js recorder.test.js` →
  13/13 PASS; `node scripts/bench/recorder-overhead.mjs --json` → exit 0,
  real output recorded verbatim in `docs/AI_HANDOFF/inventory/w2-overhead-benchmark.md`
  (emit p50 0.060 ms / p99 0.149 ms; flush p50 0.273 ms / p99 0.509 ms;
  593 B/record; 720/720 written, 0 drops; host darwin/arm64 M4, rev 71d4b45a).
- Seam proof: hook row → adapter → emit → flush → `readSegments` returns
  sanitized record; owner event never mutated; `UNKNOWN` resource never 0;
  unallowlisted/malformed input returns null and never persists; deadline
  flush through the seam returns partial/ok without blocking.
- Changes left UNCOMMITTED per contract.


## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | hook-telemetry-shaped event round-trips adapter → emit → flush → readSegments | record identical on disk; owner event never mutated; duration/latency field preserved | synthetic event shaped like `hook-telemetry.mjs` JSONL row |
| 2 | edge | unallowlisted/malformed event + absent host usage | adapter returns `null` or stamps `resource.value: null, source: 'UNKNOWN'`; never fabricates counts, never throws | crafted events |
| 3 | edge | emit under tight flush deadline through the seam | `flush({deadlineMs})` returns `partial`/`ok`, never overruns, never blocks caller | slow stub writer (unit-level, not a fault case) |
| 4 | bench | paired baseline vs instrumented runs | `--json` prints p50/p95/p99 emit+flush latency, bytes/record, heap delta across N reps; exits 0 | seeded corpus (`tests/fixtures/observability/corpus.json`) |
| 5 | unit | health counters explicit through seam | emitted/persisted/dropped counters increment visibly after mixed accept/drop run | queueSize=2 forced overflow |

## Test Files

- `tests/core/observability/observerAdapter.test.js` — cases 1, 2, 3, 5
- `tests/core/observability/recorder.test.js` — case 5 if health gap confirmed, else observerAdapter covers it
- bench verified via `node scripts/bench/recorder-overhead.mjs --json` (case 4), asserted in `observerAdapter.test.js` or a thin spawn check matching the existing `spawnSync(benchPath)` pattern

## Verification Commands

```bash
yarn vitest run tests/core/observability/observerAdapter.test.js tests/core/observability/recorder.test.js
node scripts/bench/recorder-overhead.mjs --json
```

Lint/typecheck: N/A (no project scripts).

## Acceptance Criteria

- [ ] All §Test Cases PASS; RED output for new tests recorded in Executor Report.
- [ ] Observer seam proven end-to-end with zero owner-behavior change; no sync fs, no LLM, deadline-safe.
- [ ] Overhead actually measured on this host; `w2-overhead-benchmark.md` records host, revision, workload, p50/p95/p99, variance — no fabricated target.
- [ ] `UNKNOWN` never rendered as 0; unallowlisted input never persisted.
- [ ] No diff outside Target Files (esp. none in `template_project/`, `segments/`, `support/`).
- [ ] Reviewer verdict APPROVED / APPROVED-WITH-MINOR.

## Dependencies

- (none) — wave 1, parallel with TASK-002

## Interfaces

- Consumes: `createRecorder({root,config,queueSize,writer,clock}) → {emit,startSpan,endSpan,flush,health}` (src/core/observability/emit/recorder.js); `createAdapterContext`, `emitRecord` (adapters/common.js); `readSegments(root, opts)` (segments/readSegments.js); `hook-telemetry.mjs` event shape (template_project/.claude/ukit/runtime/hook-telemetry.mjs).
- Produces:
  - `adaptHookTelemetryEvent(event, ctx?) → SemanticRecord | null` — pure, allowlisted transform; `null` on unallowlisted input.
  - `node scripts/bench/recorder-overhead.mjs [--json]` → `{ emit: {p50,p95,p99}, flush: {…}, bytesPerRecord, heapDelta, reps }`.
  - `w2-overhead-benchmark.md` consumed by W2 gate review and later waves.

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
Audit-first: `createRecorder`, adapters/common helpers, and the bench harness
already exist — verify each suspected gap (observer seam, baseline-vs-
instrumented mode, counter assertions) before writing code. If an existing
adapter already covers hook-telemetry-shaped events, skip the new file and
record the finding. The bench must measure real overhead on this host;
record the command + output verbatim into `w2-overhead-benchmark.md`.

## Reviewer Verdict

- Verdict: APPROVED
- REVIEWER_MODEL: devin/swe-2 (same as EXECUTOR_MODEL — standing Override per contract; proceed)
- Verification re-run 2026-09-25: `yarn vitest run observerAdapter.test.js recorder.test.js` → 13/13 PASS; `node scripts/bench/recorder-overhead.mjs --json` → exit 0, real fresh output (emit p50 0.0625/p99 0.1495 ms, flush p50 0.2855/p99 0.8419 ms, 720/720 written, 0 drops) — consistent with recorded `w2-overhead-benchmark.md` within run-to-run variance; no fabricated numbers.
- Seam review: `adaptHookTelemetryEvent` is pure/read-only — no fs, no sync I/O, no LLM, no owner mutation (frozen-copy assertion passes); version gate + allowlist drop unallowlisted input as null; `resource: {value: null, source: 'UNKNOWN'}` never 0; `elapsedMs: null` → `duration_ms: null` + `telemetry_complete: false` (no fabrication). Deadline flush verified non-blocking via slow-writer test (partial/ok, <5 s).
- Diff scope clean: only Target Files touched; no changes in `template_project/`, `segments/`, `support/`.
- Noted (non-blocking): executor-flagged faults.test.js case-4 ~30 s flake under parallel load belongs to TASK-002 scope, not this task; TASK-001's own bench-spawn test (case 4) is bounded and passed here.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C72 precedent). Reviewer independently re-ran Verification Commands.
