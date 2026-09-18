# TASK-067 — Lane-C fixes: CLI / source core / scripts bugs

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004/FR-005/FR-006/FR-007, §6 lane C, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C22-*` row assigned `Lane: C` in `docs/AI_HANDOFF/BUGS-2.6.4.md` — CLI/core/scripts hangs (spawn timeouts, readline EOF, unbounded loops) and the `.claude/ukit/.ukit/backups/` unbounded-growth fix at its `src/core` write path if confirmed. One bug ↔ one RED regression test ↔ one fix ↔ one commit slice.

## Target Files

- `bin/ukit`, `src/cli/**`, `src/core/**`, `src/index/**`, `src/diagnostics/**`, `src/bug/**`, `src/stack/**`, `scripts/**` — per register `Surface:` rows only.
- `tests/cli/**`, `tests/core/**`, `tests/index/**`, `tests/context/**`, `tests/scripts/**`, `tests/stack/**`, `tests/render/**`, `tests/liveness/classifyHang.test.js` — new/extended regression tests (this lane owns these trees in wave 3).
- Foreign-set files ONLY when a lane-C row's `Cross-lane files:` field grants them (SPEC §6 lane-assignment rules).
- `docs/AI_HANDOFF/BUGS-2.6.4.md` — status/commit fields of own rows only (edit protocol from TASK-064).

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro test RED before fix, GREEN after | mechanism from the register row reproduced (fake wedged npm/git/helper, fake stdin EOF, synthetic backlog) | register row evidence |
| 2 | edge (timeout-shape) | subprocess timeout kills the tree + informs user | wedged fake child → SIGTERM→KILL within budget, stderr/stdout carries actionable message | fake `npm`/`git` on PATH fixture (C21-12 test pattern) |
| 3 | edge (growth) | backup prune bound | writer path prunes aged `.bak`/date-dirs deterministically at write time or bounded sweep; pre-existing large dir tolerated | synthetic N-entry backups dir |
| 4 | edge (isolation) | diff touches only register-listed files | `git diff --name-only` subset of Target Files + register Surface paths | post-fix diff |
| 5 | regression | lane suite slice green | `yarn test tests/cli tests/core tests/index tests/context` pass; update.js/promptYesNo C21 suites unaffected | full lane slice |

## Test Files

- `tests/core/c22LaneCFixes.test.js` (or per-bug files under the owned `tests/` trees created by executor) — per SPEC §11 and the RULES test-selection resolution (`.cache/index/tests-map.json` first).

## Verification Commands

```bash
yarn test tests/cli tests/core tests/index tests/context
node --check bin/ukit
yarn test tests/liveness/classifyHang.test.js   # if touched
```

## Acceptance Criteria

- [ ] Every Lane-C register row at `fixed` with test name + commit recorded.
- [ ] Spawn fixes carry explicit `timeout` + tree-kill posture + user message consistent with the caller's budget (FR-005).
- [ ] No diff outside register-listed + granted files.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-064

## Interfaces

- Consumes: `BUGS-2.6.4.md` rows `Lane: C`; `.cache/index/tests-map.json` for test selection.
- Produces: `fixed` register rows; consumed by TASK-069 gate.

---

## Discussion

(chưa có comment)

---
