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
