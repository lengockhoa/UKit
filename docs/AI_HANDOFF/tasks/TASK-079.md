# TASK-079 — Lane-C fixes: CLI/core/scripts bugs

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004/FR-005/FR-006/FR-007/FR-008, §6 lane C, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C23-*` row assigned `Lane: C` in `docs/AI_HANDOFF/BUGS-2.6.5.md` — CLI/source-core/script hangs, unbounded spawns, src-side async-caller fixes, install-pipeline partial-apply recovery, pruner/bound fixes in `src/core/**`. Async/sync boundary fixes REQUIRE the caller census attached to the row BEFORE editing (FR-007). One bug ↔ one RED regression test ↔ one fix ↔ one commit slice. If the gate assigned this lane zero rows → `cancelled_superseded` per SPEC §14.

## Target Files

- `bin/ukit`, `src/cli/**`, `src/core/**`, `src/index/**`, `src/diagnostics/**`, `src/bug/**`, `scripts/**` — per register `Surface:` rows.
- `tests/cli/**`, `tests/core/**`, `tests/index/**`, `tests/context/**`, `tests/scripts/**`, `tests/stack/**`, `tests/render/**`, `tests/liveness/classifyHang.test.js` — new/extended regression tests.
- Foreign-set files ONLY when a lane-C row's `Cross-lane files:` field grants them (SPEC §6).
- `docs/AI_HANDOFF/BUGS-2.6.5.md` — status/commit fields of own rows only (edit protocol from TASK-076).

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro test RED before fix, GREEN after | mechanism from the register row reproduced in a temp-dir/stubbed fixture | register row evidence |
| 2 | edge (spawn-budget) | spawn fixes carry timeout + tree-kill consistent with caller budget | wedged fake child → bounded failure with named step error | fake-child fixture |
| 3 | edge (async-caller) | signature/caller fixes complete | caller census attached to row; every shipped call site `await`s; zero stale sync callers; `node --check` clean on every touched module | census list |
| 4 | edge (isolation) | diff touches only register-listed files | `git diff --name-only` subset of Target Files + register Surface paths incl. granted `Cross-lane files:` | post-fix diff |
| 5 | regression | lane suite slice green | `yarn test tests/core tests/cli tests/index tests/context tests/scripts` passes; C22 src suites unaffected | full lane slice |

## Test Files

- `tests/core/c23LaneCFixes.test.js` (or per-bug `tests/{core,cli,scripts,index}/<name>.test.js` created by executor) — per SPEC §11.

## Verification Commands

```bash
yarn test tests/core tests/cli tests/index tests/context tests/scripts
node --check src/**/*.js scripts/**/*.mjs
git diff --name-only        # isolation check vs register rows
```

## Acceptance Criteria

- [ ] Every Lane-C register row at `fixed` with test name + commit recorded.
- [ ] Spawn fixes: timeout + kill documented per call-site budget.
- [ ] Async-boundary fixes: caller census attached; zero stale sync callers.
- [ ] No diff outside register-listed + granted files.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-076

## Interfaces

- Consumes: `BUGS-2.6.5.md` rows `Lane: C` (+ `Cross-lane files:` grants); `audit/lane-c-cli.md` + `audit/lane-e-residual.md` evidence + caller census.
- Produces: `fixed` register rows; consumed by TASK-081 gate.

---

## Discussion

(chưa có comment)

---
