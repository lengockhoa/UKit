# TASK-002 — Real fault injection: SIGKILL mid-write, unwritable root, backpressure

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G2-FR04/FR05/FR06, §5
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Prove the durability contract with real fault injection — a real subprocess
SIGKILL mid-flush, a real unwritable root, and real writer backpressure —
asserting prefix preservation, quarantine, typed degradation, and explicit
gap visibility. Audit `segments/*.js` first; code fixes only where a real
fault test fails.

## Target Files

- `tests/core/observability/faults.test.js` — NEW subprocess harness
- `tests/fixtures/observability/fault-child.mjs` — NEW (or equivalent spawned child script) writing into `os.tmpdir()` roots only
- `src/core/observability/segments/{internal,readSegments,recovery,retention}.js` — audit-only; additive gap fixes traced to a failing fault test
- `src/core/observability/emit/recorder.js` — audit-only; additive gap fixes traced to a failing fault test
- `tests/core/observability/segments.test.js` — extend only on confirmed gap

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | fault | child recorder emits + SIGKILL during flush | parent re-opens store: complete prefix readable, torn tail marked incomplete/recovered, no hang, no falsified data | spawned `node` child writing `active.jsonl` in `os.tmpdir()`; parent kills mid-write |
| 2 | fault | sealed segment corrupted + SIGKILL | corrupt sealed segment quarantined (not repaired, not silently dropped); retained facts still readable | child seals segment, parent flips bytes, recovery pass |
| 3 | fault | unwritable root (chmod 0 / EACCES) | typed degraded result (`ok:false`/reason), bounded queue holds or recorder disables explicitly, health shows degraded counters, process exits — never hangs | `fs.chmodSync(root, 0)` tmpdir (skip-if-root note) |
| 4 | fault | writer slower than emit rate (backpressure) | drops bounded at queueSize, `dropped`/`queue-full` reasons counted, `flush` returns `partial` within deadline, heap does not grow unboundedly | child with artificial slow writer + high emit rate |
| 5 | edge | parent crash between rotate and seal-complete | recovery distinguishes sealed-vs-active; partial seal metadata never yields a false "sealed" claim | crafted segment dir |

## Test Files

- `tests/core/observability/faults.test.js` — cases 1–5

## Verification Commands

```bash
yarn vitest run tests/core/observability/faults.test.js tests/core/observability/segments.test.js
yarn vitest run tests/core/observability/recorder.test.js
```

Lint/typecheck: N/A (no project scripts).

## Acceptance Criteria

- [ ] All §Test Cases PASS; RED output for new tests recorded in Executor Report.
- [ ] Faults are real: actual `SIGKILL` to a spawned child, actual chmod/EACCES, actual slow writer — no mock substituting for the fault.
- [ ] Prefix preserved after kill; torn tail marked; sealed corruption quarantined without falsification; gaps visible via health/readSegments coverage.
- [ ] No per-event fsync introduced; no unbounded wait; no sync fs on emit path.
- [ ] No diff outside Target Files; `template_project/` untouched.
- [ ] Reviewer verdict APPROVED / APPROVED-WITH-MINOR.

## Dependencies

- (none) — wave 1, parallel with TASK-001

## Interfaces

- Consumes: `createRecorder`, `appendRecord(root, record, policy)`, `rotateIfNeeded(root, policy)`, `enforceRetention(root, policy)`, `recoverTail(segmentPath, opts)`, `quarantineSegment(root, name, reason, opts)`, `readSegments(root, opts)` — signatures frozen; fault evidence consumed by TASK-003.
- Produces: `tests/core/observability/faults.test.js` + `fault-child.mjs` harness; fault-evidence findings recorded in Executor Report for TASK-003's `w2-durability-contract.md`.

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
Existing `segments.test.js` covers simulated truncation, rotation, caps,
symlinks, expired coverage — the gap is REAL injection. Children must write
into `os.tmpdir()` only, never `.ukit/storage`. For case 3, guard with a
skip-if-euid-0 note (running as root bypasses chmod 0). If a fault reveals a
real segment-store bug, fix additively and cite the failing test. Durability
claim stays honest: no per-event fsync → lost tail bounded by flush
interval; never claim zero critical loss.

## Executor Report

EXECUTOR_MODEL: devin/swe-2
STATUS: DONE — uncommitted

FILES: tests/core/observability/faults.test.js (NEW, cases 1–5), tests/fixtures/observability/fault-child.mjs (NEW). src/ audit-only: no gaps found, zero production edits.

RED (fixture absent, recorded before implementation):
  Test Files  1 failed (1); Tests 3 failed | 2 passed (5)
  → child spawn: MODULE_NOT_FOUND tests/fixtures/observability/fault-child.mjs (cases 1, 2, 4)

VERIFY:
  yarn vitest run faults.test.js segments.test.js → 12/12 PASS
  yarn vitest run recorder.test.js → 8/8 PASS

FAULT-EVIDENCE findings (for TASK-003 w2-durability-contract.md):
  - Real SIGKILL mid-write: complete prefix served immediately; torn tail counted as coverage.partial_tail_bytes, never parsed; recoverTail truncates and marks meta.recovered. No falsification.
  - Corrupt sealed segment: checksum_mismatch → quarantine/ (bytes preserved, never repaired/dropped); degraded[] entry visible; write path unaffected.
  - chmod-0 root: appendRecord → {ok:false,reason:'io_*'}; recorder flush → typed 'error', write_failures counted, queue stays bounded; no hang (<10s observed <1s).
  - Slow writer at 30 emits/queue 8: dropped_oldest>0 queue-full reported; flush 'partial' within deadline; heap bounded.
  - Crash between link+unlink and meta write (case 5): orphan seg-*.jsonl without meta is quarantined on read — never served as sealed; crafted parent-side (deterministic post-crash state), sidestepping reviewer-noted child timing issue; state.next_segment_seq collision resolves via EEXIST retry.
  - No per-event fsync added; lost tail bounded by flush interval as specified.

## Executor Report (fix round 1)

EXECUTOR_MODEL: devin/swe-2

- Fixed the BLOCKER: `exit()` in `spawnChild` attached `once('exit')` lazily after `waitFor` resolved — a fast child (~265ms in case 4) fired 'exit' before the listener existed, so the await never settled → the ~40% 30s timeouts.
- Fix: capture `'close'` eagerly at spawn in a shared promise (close fires after stdio flush and the promise buffers the result regardless of when `exit()` is called). Plumbing-only change; no production code or assertions altered.
- Verification: `vitest run tests/core/observability/faults.test.js` — 5/5 passing in 6 consecutive standalone runs, ~460ms each (previously ~30s on hangs).
- Left uncommitted as required.

## Reviewer Verdict (Round 2)

REVIEWER_MODEL: devin/swe-2 · Override: EXECUTOR_MODEL identical to reviewer model — standing override noted, proceeding on evidence.
VERDICT: **APPROVED** — 2026-09-25

- Flake fix verified in source (`faults.test.js:98-104`): `closed` promise captures `child.once('close')` eagerly at spawn, buffered by the Promise so a fast child cannot miss the event; `exit()` just returns it. Race eliminated at the source, not symptom-patched. Assertions and production code untouched (`src/` zero edits).
- Stability: 3 consecutive standalone runs — 5/5 PASS each, ~480ms, zero 30s hangs (previously ~40% timeout rate). Plus segments.test.js + recorder.test.js: 15/15 PASS.
- All Round-1 conditions met: real faults (SIGKILL, chmod-0, slow writer), prefix preservation, quarantine, bounded queue, no per-event fsync, tmpdir-only writes, no diff outside Target Files.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C72 precedent). Reviewer independently re-ran Verification Commands.
