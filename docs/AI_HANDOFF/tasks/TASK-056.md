# TASK-056 — Lane-C fixes: CLI, source core, diagnostics

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004/FR-005/FR-007, §6 lane C, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C21-*` row assigned `Lane: C` in `docs/AI_HANDOFF/BUGS-2.6.2.md` — CLI subprocess hangs (e.g. `src/core/update.js` timeout-less `spawnSync` if confirmed), interactive-prompt non-termination, gateway/install probe stalls, index-source wedges, and `classifyHang` coverage gaps for newly-confirmed signatures.

## Target Files

- `bin/ukit`, `src/**` (all subdirs) — per register `Surface:` rows only.
- `tests/cli/**`, `tests/core/**`, `tests/index/**`, `tests/context/**`, `tests/bug*/**`, `tests/stack*/**` — prefer `tests/cli|core|index|context`; `tests/manifest/**`, `tests/consistency/**`, `tests/handoff/**` are lane-D-owned (defer via Discussion or `Cross-lane files:` grant).
- `tests/liveness/classifyHang.test.js` — this lane's sole liveness file.
- Foreign-set files ONLY when a lane-C row's `Cross-lane files:` field grants them (SPEC §6 lane-assignment rules) — majority-ownership rule.
- `docs/AI_HANDOFF/BUGS-2.6.2.md` — status/commit fields of own rows only.

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro RED → fix → GREEN | mechanism reproduced with fake npm/git binaries or stubbed spawn | register row evidence |
| 2 | edge (spawn) | wedged subprocess times out with message | fake `npm`/`git` that never exits → bounded failure + user-facing error, no hang | fake binary on PATH fixture |
| 3 | edge (interactive) | prompt paths terminate on non-TTY/EOF | closed stdin → exit with message, never re-prompt loop | piped-stdin fixture |
| 4 | edge (classifier) | new hang signatures classified | each newly-confirmed hang class has a `classifyHang` signature (if that module confirmed in scope) | signature table |
| 5 | regression | lane suite slice green | `yarn test tests/cli tests/core tests/index tests/liveness/classifyHang.test.js` pass | full lane slice |

## Test Files

- `tests/core/update.test.js` (or existing equivalent — verify current name before creating), `tests/cli/*.test.js` per bug, `tests/liveness/classifyHang.test.js` for classifier rows.

## Verification Commands

```bash
yarn test tests/cli tests/core tests/index tests/context
yarn test tests/liveness/classifyHang.test.js
node --check src/**/*.js
```

## Acceptance Criteria

- [ ] Every Lane-C register row at `fixed` with test name + commit recorded.
- [ ] Every shipped child-process call in touched files carries explicit timeout + tree-kill (SPEC FR-005).
- [ ] Interactive paths verified terminating under non-TTY/EOF.
- [ ] No diff outside register-listed files.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-053

## Interfaces

- Consumes: `BUGS-2.6.2.md` rows `Lane: C`.
- Produces: `fixed` register rows; bounded CLI/subprocess behavior; consumed by TASK-058 gate.

---

## Discussion

(chưa có comment)
