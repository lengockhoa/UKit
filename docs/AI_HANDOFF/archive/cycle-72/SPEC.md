# SPEC — C72 data-foundation W2 G2 (DF-04/05 recorder + durability)

> 2026-09-25. Canonical spec for cycle C72. Implements queued
> `queued/data-foundation/PLAN.md` §3 row W2 G2 (DF-04, DF-05) + §4–§6 gates,
> re-based onto main @ `82c60684` (post-C71). The DF recorder/durability stack
> shipped in C54; C71 froze the W1 semantic/privacy contract. This slice
> **audits, gap-closes, and proves** the recorder + durability layer against
> the W2 gate — it is NOT a greenfield re-implementation. Recorder flag
> stays `off` by default; no producer migration; rollback = `observability.
> stage: 'off'`. MUST applies only to this slice.

## 1. Problem and evidence

W2 G2 requires: bounded emit/queue/writer for observable events; segment
integrity/recovery/rotation/retention with hard caps; a minimal observer
adapter attaching to existing owners without altering their behavior; an
overhead benchmark (baseline vs instrumented, real measurement); proof of no
hook hang / no unsafe fsync; and real fault-injection tests (kill mid-write,
disk full, backpressure) — not mocks.

Inventory of what already exists on main (audit verified this cycle):

- `src/core/observability/emit/recorder.js` — `createRecorder({root,config,
  queueSize,writer,clock}) → {emit,startSpan,endSpan,flush,health}`;
  synchronous non-throwing `emit()`, bounded queue (drop-oldest),
  deadline-raced `flush()` returning `partial`/`error`, stage gate read live
  per emit (`off` = immediate kill switch), `UNKNOWN` resource stamping.
- `src/core/observability/emit/config.js` — `resolveStage(config)` mirrors
  `resolveConfigStage`; fail-closed to `'off'`.
- `src/core/observability/segments/{internal,readSegments,recovery,
  retention}.js` — `appendRecord`, `rotateIfNeeded`, `enforceRetention`,
  `readSegments(root,opts)`, `recoverTail`, `quarantineSegment`; sealed-segment
  checksums, hard cap + importance-ordered eviction, corrupt-tail recovery,
  no per-event fsync.
- `src/core/observability/adapters/{common,routeAdapter,decisionAdapter,
  contextAdapter}.js` — read-side adapters over ledger/decision/context data.
- `tests/core/observability/{recorder,segments,adapters}.test.js` —
  queue-overflow/deadline-flush/UNKNOWN-stamp (recorder), rotation/recovery/
  cap/degraded/symlink/expired-coverage (segments).
- `scripts/bench/data-foundation.mjs` — seeded corpus + `--recorder` /
  `--analytics` modes.

Gaps the W2 audit surfaces (candidates; executor re-verifies each before
touching code):

- **G-a — No baseline-vs-instrumented overhead comparison.** `--recorder`
  emits the corpus but nothing measures instrumented vs uninstrumented hot
  path (p50/p95/p99 emit cost, bytes/trace/day, heap). DF-04 acceptance
  requires a measured distribution, not a hypothetical µs target.
- **G-b — No live-observer adapter for hook telemetry.** Adapters are
  read-side transforms; nothing shows an installed-runtime owner
  (`hook-telemetry.mjs` class) feeding `emit()` inside a hook deadline.
  DF-04's "minimal observer adapter" is unproven.
- **G-c — Fault injection is simulated, not real.** "Hard kill" is an
  appended partial line; "disk full" is a stub writer returning
  `disk_full`. W2 demands real fault injection: SIGKILL a subprocess
  mid-flush, an actually-unwritable root, a slow-writer backpressure
  subprocess — and independently verify recovered bytes/quarantine.
- **G-d — Recorder health / counters not specified end-to-end.** `health()`
  exists; emitted/persisted/dropped + gap visibility must be asserted as a
  contract so downstream analysis can see loss.

## 2. Goals (G2-FR)

- **G2-FR01 Bounded emit contract.** `emit()` synchronous, O(1)-bounded,
  never throws; drop-oldest at queue bound with explicit `dropped` reason
  and counters; `flush({deadlineMs})` returns `partial` before overrun;
  writer failure typed `error`, user task unaffected; `stage:'off'`
  immediate kill switch. (Audit existing; extend tests only on real gap.)
- **G2-FR02 Minimal observer adapter.** One documented seam attaching an
  existing observable owner to the recorder (e.g. hook-telemetry-shaped
  events → `emit()`) with zero change to owner behavior, no LLM, no sync fs,
  deadline-safe. Proven by test through a simulated owner event, not by
  editing `template_project/` hooks in this cycle.
- **G2-FR03 Overhead benchmark.** Extend `scripts/bench/data-foundation.mjs`
  (or a sibling script under `scripts/bench/`) with a paired
  baseline-vs-instrumented mode: same seeded workload, N repetitions,
  reports p50/p95/p99 emit+flush cost, bytes/record, heap delta. Numbers
  recorded in a result artifact under `docs/AI_HANDOFF/inventory/` (or
  `benchmark/`); no fabricated targets.
- **G2-FR04 Real fault injection.** Subprocess-level tests:
  (a) child writes + SIGKILL mid-flush → parent re-opens store, recovers
  complete prefix, marks incomplete tail, quarantines corrupt sealed data;
  (b) unwritable/EACCES root (chmod or read-only tmpdir) → typed degraded
  result, no hang, recorder disables or queues-bounded;
  (c) backpressure: writer slower than emit rate → bounded drop counts,
  `partial` flush, no unbounded memory.
  Mocks forbidden for the fault itself; a stub `writer` may still drive
  unit cases elsewhere.
- **G2-FR05 Health + gap visibility.** `health()` exposes
  emitted/persisted/dropped/degraded counters; after faults, gaps are
  observable (drop counters, recovered/incomplete marks, quarantine list) —
  never silently elided, never claimed as zero without fault evidence.
- **G2-FR06 Segment durability contract.** Rotation seals checksum+metadata;
  retention enforces age+size+hard-total cap with importance ordering;
  `readSegments` reads only retained facts and reports expired coverage.
  Durability statement documented: no per-event fsync → lost tail is bounded
  by flush interval; never claim zero critical loss.

## 3. Non-goals

No producer migration to recorder, no `template_project/` hook wiring (the
observer seam is proven, not enabled), no enablement by default
(`observability.stage` stays `off`), no support-projection changes, no
analytics/evaluation work (W3/W5), no cross-platform/network-FS support
claims (macOS local FS only is measured; everything else stays `unknown`),
no version bump or publish.

## 4. Deliverable shapes (frozen before tasks go `ready`)

| Artifact | Shape |
|---|---|
| `src/core/observability/emit/*.js` | audit + additive gap fixes only; no hot-path restructure |
| `src/core/observability/adapters/hookTelemetryAdapter.js` (new, if gap confirmed) | `adaptHookTelemetryEvent(event, ctx?) → SemanticRecord|null` — pure transform, allowlisted fields only |
| `scripts/bench/recorder-overhead.mjs` (new) or `--overhead` flag on `data-foundation.mjs` | paired baseline/instrumented runs; prints p50/p95/p99 + bytes + heap; machine-readable `--json` |
| `docs/AI_HANDOFF/inventory/w2-overhead-benchmark.md` (new) | recorded bench output: host, revision, workload, distribution, variance |
| `tests/core/observability/faults.test.js` (new) | subprocess SIGKILL mid-write, unwritable root, backpressure; real faults only |
| `tests/core/observability/recorder.test.js` / `segments.test.js` | additive cases only where audit finds a real gap |
| `docs/AI_HANDOFF/inventory/w2-durability-contract.md` (new) | explicit lost-tail bound, cap semantics, coverage unknowns |

## 5. Safety contract

No fsync/fdatasync per event on the hook path; no blocking sync fs in `emit`/
`flush`; no persistent daemon; bounded queue and bounded flush deadline are
the only backpressure mechanisms — never an unbounded wait. Fault tests run
in `os.tmpdir()` subprocesses, never against real `.ukit/storage`. Recovery
preserves complete prefix and quarantines rather than repairs sealed
corruption. Rollback = `observability.stage:'off'` (default) — zero source
callers are migrated, so off ⇒ byte-identical behavior.

## 6. Acceptance

- G2-FR01..06 each covered by ≥1 green test or recorded artifact; real-fault
  suite proves prefix preservation + quarantine + typed degradation.
- Overhead numbers actually measured on this host and written to the
  inventory artifact; statement is distribution + variance, no target µs.
- `yarn vitest run tests/core/observability/` green; `yarn test` clean at
  wave boundary.
- Zero diffs in `template_project/` hooks, `support/`, `analytics/`,
  `evaluation/`, flags, or producer call sites.
- Reviewer verdict APPROVED / APPROVED-WITH-MINOR after fresh re-run.

## 7. Explicit unknowns (carried, not resolved)

- network-FS/SMB durability: `unknown` — macOS local FS only is exercised;
  capability matrix cell must not be upgraded by this cycle.
- provider-usage capture (`model-token-usage-events`, `prompt-cache-signal`):
  `unknown` on all engines — UNKNOWN stamping contract (G2-FR01) covers the
  blind spot, never fabricates.
- installed-runtime deadline margin under `hook-telemetry.sh` shell
  overhead: `unknown` — observer seam proven in-process; real shell-hook
  deadline proof deferred to a future enablement cycle.
