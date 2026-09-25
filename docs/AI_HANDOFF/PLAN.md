# PLAN — C72 data-foundation W2 G2 (DF-04/05 recorder + durability)

## 1. Intent and scope

Close the W2 G2 gate on main @ `82c60684`: prove bounded emit/queue/writer,
segment integrity/recovery/rotation/retention with hard caps, a minimal
observer adapter seam, a measured overhead benchmark, and real
fault-injection tests (SIGKILL mid-write, unwritable root, backpressure).
The C54 recorder/durability stack already exists — this is an
audit + gap-close + proof slice, not re-implementation. **Recorder flag off;
zero producer migration; zero `template_project/` hook changes; rollback =
`observability.stage:'off'`.** SPEC.md G2-FR01–06 is normative. Carried
answers (no new questions): unknown ≠ 0; quality > speed > tokens; fault
tests must inject real faults, not mocks.

## 2. Approach and file ownership

- TASK-001 (observer adapter seam + overhead benchmark — wave 1):
  - `src/core/observability/adapters/hookTelemetryAdapter.js` (NEW, only if
    audit confirms no existing seam) — `adaptHookTelemetryEvent(event, ctx?)
    → SemanticRecord|null`; pure transform, allowlisted fields, `null` on
    unallowlisted input, `UNKNOWN` for absent host measurements.
  - `scripts/bench/recorder-overhead.mjs` (NEW) — paired baseline-vs-
    instrumented runs over the seeded corpus; prints p50/p95/p99 emit+flush
    latency, bytes/record, heap delta; `--json` machine-readable.
  - `docs/AI_HANDOFF/inventory/w2-overhead-benchmark.md` (NEW) — recorded
    actual output: host, revision, workload, distribution, variance.
  - `tests/core/observability/observerAdapter.test.js` (NEW) — seam round-
    trip: owner-shaped event → adapter → `emit()` → `flush()` →
    `readSegments`; deadline-bounded; absent-usage → UNKNOWN.
  - `tests/core/observability/recorder.test.js` — extend only if audit
    finds a real G2-FR01/FR05 gap (health counters, deadline flush).
- TASK-002 (real fault injection — wave 1, parallel):
  - `tests/core/observability/faults.test.js` (NEW) — subprocess harness:
    (a) child `createRecorder` + emit + SIGKILL mid-flush → parent recovers
    complete prefix, tail marked incomplete, sealed corruption quarantined;
    (b) chmod-0 unwritable root → typed degraded result, no hang, bounded
    queue, health shows degraded counters; (c) writer slower than emit
    rate → bounded drops + `partial` flush + bounded heap.
  - Fault harness helper under `tests/fixtures/observability/` (or inline
    spawned `node -e` children) — children write only into `os.tmpdir()`.
  - `src/core/observability/segments/*.js` — audit-only gap fixes; any edit
    must trace to a fault test that failed without it.
- TASK-003 (durability contract + capability honesty — wave 2, depends on
  TASK-002 fault evidence):
  - `docs/AI_HANDOFF/inventory/w2-durability-contract.md` (NEW) — lost-tail
    bound, cap/eviction semantics, quarantine semantics, gap-visibility
    contract, explicit unknowns (network FS, installed-hook deadline).
  - `tests/consistency/w2Durability.test.js` (NEW) — durability contract
    doc asserts only what fault tests prove: no "zero loss" claim, every
    capability cell cited exists verbatim in `w0-df-capabilities.yaml`,
    `unknown` stays `unknown`.

## 3. Waves (≤2 parallel)

| Wave | Tasks | Ownership |
|---|---|---|
| W1 | TASK-001 ∥ TASK-002 | Disjoint: TASK-001 owns `adapters/hookTelemetryAdapter.js`, `scripts/bench/recorder-overhead.mjs`, `observerAdapter.test.js`, `recorder.test.js`, `inventory/w2-overhead-benchmark.md`; TASK-002 owns `faults.test.js`, fault fixture/helper, `segments/*.js` gap fixes |
| W2 | TASK-003 | Depends on TASK-002 (needs real fault evidence before writing the contract); disjoint files |

## 4. Test plan

TDD where behavior is new: observer adapter, overhead bench mode, and the
three fault cases are RED-before-code (failing test → implement). Audit-gap
fixes to `emit/`/`segments/` follow the same discipline — write the fault/
counter assertion first; if it already passes, record GREEN and move on (no
manufactured RED). Fault tests MUST inject the real fault (real subprocess
SIGKILL, real chmod, real slow writer) — a stub `writer` function is allowed
only for unit cases, never as the fault. `tests-map.json` coverage is sparse
for observability; Verification Commands name suite files directly. Full
`yarn test` at wave boundary. Lint/typecheck: N/A (no scripts).

## 5. Verification Commands

```bash
yarn vitest run tests/core/observability/observerAdapter.test.js tests/core/observability/recorder.test.js
yarn vitest run tests/core/observability/faults.test.js tests/core/observability/segments.test.js
yarn vitest run tests/consistency/w2Durability.test.js
node scripts/bench/recorder-overhead.mjs --json     # recorded into w2-overhead-benchmark.md
yarn vitest run tests/core/observability/           # slice sweep
yarn test                                           # wave boundary
git diff --check
```

## 6. Acceptance Criteria

- SPEC G2-FR01–06 satisfied; all three fault kinds proven with real
  injection (prefix preserved after SIGKILL, typed degradation on
  unwritable root, bounded drops under backpressure).
- Overhead measured on this host and recorded; report is a distribution +
  variance, no fabricated target.
- Durability contract doc states lost-tail bound honestly; no zero-loss or
  network-FS claims; unknown cells preserved.
- No diffs in `template_project/`, `privacy/`, `support/`, `analytics/`,
  `evaluation/`, flags/config, or producer call sites.
- `yarn test` clean at boundary; reviewer APPROVED / APPROVED-WITH-MINOR.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor
tier separation is structurally unavailable; standing human-approved override
on record for C52–C71 (same host). Reviewer must still independently re-run
Verification Commands and refuse rubber-stamping.

## Planner Report

PLANNER_MODEL: devin/swe-2

## Planner Self-Audit

Checklist: scope = W2 G2 only (DF-04/05; no W3 analytics/W4 support work);
flag-off/no-producer-migration honored — template_project hooks, support,
analytics, evaluation explicitly out of scope; audit-first framing verified
against on-disk code (createRecorder, segment store, adapters, bench harness,
recorder/segments/adapters test suites all exist); real-fault requirement
encoded (subprocess SIGKILL, chmod, slow writer — mocks forbidden for the
fault itself); ≤2 parallel with disjoint ownership; each task has exact
files, signatures, test files, commands, ≥1 happy + ≥2 edge; unknown-cells-

stay-unknown enforced via consistency test; override block present.

## Plan Review

REVIEWER: code-reviewer (devin/swe-2) · 2026-09-25 · REVIEW_TARGET_TYPE=plan

VERDICT: APPROVED

Findings:
- Audit claims verified on disk: `createRecorder({root,config,queueSize,writer,clock}) → {emit,startSpan,endSpan,flush,health}` exists with drop-oldest bounded queue, deadline-raced `flush` returning `partial`/`error`, live stage gate, `UNKNOWN` resource stamping (emit/recorder.js:297). Segments expose `quarantineSegment`/`recoverTail` (recovery.js:38,74), `rotateIfNeeded`/`enforceRetention`/`appendRecord` (retention.js), `readSegments` coverage (readSegments.js:43). Zero `fsync` in emit/segments. Adapters are read-side; `createAdapterContext`/`emitRecord` exist (common.js:42,55). `data-foundation.mjs` has `--recorder`/`--analytics` but no paired baseline-vs-instrumented mode → gap G-a real. `hook-telemetry.mjs` exists on disk; no observer seam → G-b real. Fault coverage is simulated-only → G-c real.
- Exit-evidence coverage complete: overhead benchmark → TASK-001 case 4 + `w2-overhead-benchmark.md`; no-hook-hang/no-unsafe-fsync enforced by safety contract + recorder tests; real fault injection (SIGKILL/EACCES/backpressure) → TASK-002 cases 1–4; hard cap + explicit gaps → segments audit + TASK-002 case 4 + TASK-003 honesty test; rollback `recorder=off` stated in SPEC §5 + PLAN §1.
- Wave design sound: TASK-001 ∥ TASK-002 ownership disjoint (adapters/bench vs faults/segments; recorder.js is audit-only in both — low collision risk since edits must trace to failing tests); TASK-003 correctly depends on TASK-002 case names for citation traceability.
- Testability: all tasks carry TDD cases, exact files, verification commands, skip-if-euid-0 guard noted for chmod case.
- Override block present (human-approved, single-model host) with anti-rubber-stamp clause.
- Minor (non-blocking): `scripts/bench/` naming precedent is hyphenated; `recorder-overhead.mjs` conforms — fine. TASK-002 case 5 (rotate/seal window) is the only non-obvious fault; child timing may need small sync marker — executor handles.
