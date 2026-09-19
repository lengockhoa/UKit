# TASK-077 — Lane-A fixes: hook/staging/announcement bugs

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003/FR-004/FR-005/FR-007/FR-008, §6 lane A, §8 contract, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C23-*` row assigned `Lane: A` in `docs/AI_HANDOFF/BUGS-2.6.5.md` — hook-script hangs, silent exits on blocking/degrade paths, stdin-staging defects, async-caller fixes inside `.sh` node blocks, lockout escape valves in lane-A files. One bug ↔ one RED regression test ↔ one fix ↔ one commit slice. If the gate assigned this lane zero rows, this task is `cancelled_superseded` per SPEC §14 (Discussion note records it).

## Target Files

- `.claude/hooks/*.sh`, `templates/.claude/hooks/*.sh` — per register `Surface:` rows.
- `.claude/ukit/runtime/hook-input.sh`, `.claude/ukit/runtime/hook-input.mjs`, `templates/.claude/ukit/runtime/hook-input.*` — per register rows.
- `tests/hooks/**` — new/extended regression tests.
- Foreign-set files ONLY when a lane-A row's `Cross-lane files:` field grants them (SPEC §6).
- `docs/AI_HANDOFF/BUGS-2.6.5.md` — status/commit fields of own rows only (edit protocol from TASK-076).

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro test RED before fix, GREEN after | mechanism from the register row reproduced in a temp-dir/stubbed fixture | register row evidence |
| 2 | edge (contract) | announcement fixes emit exact §8 JSON shapes | byte-level assertion of `systemMessage`/`permissionDecisionReason`/`decision.reason` on the blocking/degrade path; silent stays only for §8-legal paths | hook fixture harness |
| 3 | edge (deadline) | sync→async conversions keep deadline coverage | converted `fsp` reads sit AFTER the armed unref'd deadline; deadline fires under stalled-fs stub; `process.exit` reached | stalled-fs fixture |
| 4 | edge (async-caller) | async-caller fixes await + handle rejection | un-awaited call sites now `await`; swallowed rejections either surface per §8 or use a safe-typed fallback that cannot produce wrong-branch undefined/NaN | caller census row |
| 5 | edge (isolation) | diff touches only register-listed files | `git diff --name-only` subset of Target Files + register Surface paths incl. granted `Cross-lane files:` | post-fix diff |
| 6 | regression | lane suite slice green | `yarn test tests/hooks` passes; C21/C22 hook suites unaffected | full lane slice |

## Test Files

- `tests/hooks/c23LaneAFixes.test.js` (or per-bug `tests/hooks/<name>.test.js` created by executor) — per SPEC §11.

## Verification Commands

```bash
yarn test tests/hooks
bash -n .claude/hooks/*.sh
git diff --name-only        # isolation check vs register rows
```

## Acceptance Criteria

- [ ] Every Lane-A register row at `fixed` with test name + commit recorded.
- [ ] §8 shapes byte-asserted for every announcement fix; no silent blocking/degrade path left in touched files.
- [ ] Template + installed mirror edited together; parity suites green.
- [ ] No diff outside register-listed + granted files.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-076

## Interfaces

- Consumes: `BUGS-2.6.5.md` rows `Lane: A` (+ `Cross-lane files:` grants); `audit/lane-a-hooks.md` + `audit/lane-e-residual.md` evidence.
- Produces: `fixed` register rows; consumed by TASK-081 gate.

---

## Discussion

(chưa có comment)

---
