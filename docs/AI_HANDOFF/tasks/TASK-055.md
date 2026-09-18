# TASK-055 — Lane-B fixes: runtime modules, index helpers, omp bridge, cache growth

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004/FR-005/FR-006/FR-007/FR-008, §6 lane B, §8 contract
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C21-*` row assigned `Lane: B` in `docs/AI_HANDOFF/BUGS-2.6.2.md` — runtime-module hangs (spawn timeouts, lock waits, payload lifecycle), index-helper stalls, omp bridge wedges, and unbounded `.ukit/storage/cache/**` growth (incl. the 3,618-file `tee/` dir if confirmed).

## Target Files

- `.claude/ukit/runtime/*.mjs` EXCEPT `hook-input.*` (lane A owns), `.claude/ukit/index/*.mjs`, `templates/.claude/ukit/**` (except `runtime/hook-input.*`), `templates/.omp/**` EXCEPT `templates/.omp/config.yml` (lane D owns), `.omp/hooks/**` — per register `Surface:` rows only.
- `tests/liveness/**` EXCEPT `classifyHang.test.js` (lane C owns that file).
- Foreign-set files ONLY when a lane-B row's `Cross-lane files:` field grants them (SPEC §6 lane-assignment rules) — majority-ownership rule.
- `docs/AI_HANDOFF/BUGS-2.6.2.md` — status/commit fields of own rows only.

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro RED → fix → GREEN | mechanism reproduced with fake binaries/temp dirs/deterministic delays (C19 test posture) | register row evidence |
| 2 | edge (timeout) | spawned children die on expiry | timed-out fake child leaves no live descendant; tree-kill verified | fake hanging binary fixture |
| 3 | edge (growth) | cache writers bounded at documented cap | seeded >cap dir pruned/rotated at write or bounded sweep; first-sweep cost amortized | synthetic oversized cache dir |
| 4 | edge (block-loop) | stop/ledger machinery reaches loud terminal state | repeated-block scenario ends in release-with-notice or block-with-instructions (SPEC FR-004) | synthetic stale state |
| 5 | regression | lane suite slice green | `yarn test tests/liveness` + relevant hook-chain suites pass; C19 fixes unregressed | full lane slice |

## Test Files

- `tests/liveness/hangScenarios.test.js` (extend), or per-bug `tests/liveness/<name>.test.js` created by executor. `tests/liveness/classifyHang.test.js` is OFF-LIMITS (lane C).

## Verification Commands

```bash
yarn test tests/liveness
yarn test tests/hooks
node --check .claude/ukit/runtime/*.mjs .claude/ukit/index/*.mjs
```

## Acceptance Criteria

- [ ] Every Lane-B register row at `fixed` with test name + commit recorded.
- [ ] Spawn fixes carry explicit timeout + tree-kill consistent with caller budget (SPEC FR-005).
- [ ] Growth fixes enforce a documented bound (SPEC FR-006) that tolerates pre-existing oversized dirs.
- [ ] Template + installed mirror edited together; parity suites green.
- [ ] No diff outside register-listed files.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-053

## Interfaces

- Consumes: `BUGS-2.6.2.md` rows `Lane: B`.
- Produces: `fixed` register rows; bounded cache/spawn behavior; consumed by TASK-058 gate.

---

## Discussion

(chưa có comment)
