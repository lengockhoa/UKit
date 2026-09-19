# TASK-078 — Lane-B fixes: runtime/index/omp/storage bugs + async-boundary fixes

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004/FR-005/FR-006/FR-007/FR-008, §6 lane B, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C23-*` row assigned `Lane: B` in `docs/AI_HANDOFF/BUGS-2.6.5.md` — runtime-module hangs, unbounded/non-converging storage growth, lock/spawn gaps, async-export boundary fixes inside `.mjs`/omp surfaces, the `buildCompactThresholds` double-read if confirmed, sweep-swallow and crash-streak file issues if confirmed. Async/sync boundary fixes REQUIRE the caller census attached to the row BEFORE editing (FR-007). One bug ↔ one RED regression test ↔ one fix ↔ one commit slice. If the gate assigned this lane zero rows → `cancelled_superseded` per SPEC §14.

## Target Files

- `.claude/ukit/runtime/*.mjs` (except `hook-input.*` — lane A), `templates/.claude/ukit/runtime/**` (except `hook-input.*`) — per register `Surface:` rows.
- `.claude/ukit/index/*.mjs`, `templates/.claude/ukit/index/**` — per register rows.
- `templates/.omp/**` EXCEPT `config.yml` (lane D owns), `.omp/**` EXCEPT `config.yml` — per register rows.
- `.ukit/storage/**` EXCEPT `config.json` (lane D owns) — per register rows (bounds/sweeps/state writers).
- `.claude/ukit/*.json` top-level state files (incl. `*.lock`) — per register rows.
- `tests/liveness/**` except `classifyHang.test.js` (lane C owns) — new/extended regression tests.
- Foreign-set files ONLY when a lane-B row's `Cross-lane files:` field grants them (SPEC §6) — async-caller fixes may need `.sh` call sites; the row's `Cross-lane files:` grant MUST name them explicitly before edit.
- `docs/AI_HANDOFF/BUGS-2.6.5.md` — status/commit fields of own rows only (edit protocol from TASK-076).

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro test RED before fix, GREEN after | mechanism from the register row reproduced in a temp-dir/stubbed fixture | register row evidence |
| 2 | edge (convergence) | growth bound actually reached | for each fixed bound: deterministic trigger (not only probabilistic), bound holds when writes stop; expected drain stated in code comment | synthetic N-file backlog fixture |
| 3 | edge (async-caller) | signature/caller fixes complete | caller census attached to row; every shipped call site `await`s (or safe-typed fallback wired); zero stale sync callers; `node --check` clean on every touched module | census list |
| 4 | edge (isolation) | diff touches only register-listed files | `git diff --name-only` subset of Target Files + register Surface paths incl. granted `Cross-lane files:` | post-fix diff |
| 5 | regression | lane suite slice green | `yarn test tests/liveness` + `yarn test tests/index` pass; C22 bound suites unaffected | full lane slice |

## Test Files

- `tests/liveness/c23LaneBFixes.test.js` (or per-bug `tests/liveness/<name>.test.js` / `tests/index/<name>.test.js` created by executor) — per SPEC §11.

## Verification Commands

```bash
yarn test tests/liveness
yarn test tests/index
node --check .claude/ukit/runtime/*.mjs .claude/ukit/index/*.mjs
git diff --name-only        # isolation check vs register rows
```

## Acceptance Criteria

- [ ] Every Lane-B register row at `fixed` with test name + commit recorded.
- [ ] Async-boundary fixes: caller census attached; zero stale sync callers; wrong-branch undefined/NaN paths closed.
- [ ] Growth fixes: deterministic bound trigger + documented convergence; no O(n) hot-path scan beyond cap.
- [ ] Template + installed mirror edited together; parity suites green.
- [ ] No diff outside register-listed + granted files.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-076

## Interfaces

- Consumes: `BUGS-2.6.5.md` rows `Lane: B` (+ `Cross-lane files:` grants); `audit/lane-b-runtime.md` + `audit/lane-e-residual.md` evidence + caller census.
- Produces: `fixed` register rows; consumed by TASK-081 gate.

---

## Discussion

(chưa có comment)

---
