# TASK-054 — Lane-A fixes: hook scripts, stdin staging, announcements

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003/FR-004/FR-007/FR-008, §8 output contract, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C21-*` row assigned `Lane: A` in `docs/AI_HANDOFF/BUGS-2.6.2.md` — hook-level hangs, stdin-staging races, and silent blocking/degrade exits. One bug ↔ one RED regression test ↔ one fix ↔ one commit slice.

## Target Files

- `.claude/hooks/*.sh`, `templates/.claude/hooks/*.sh` — per register `Surface:` rows only.
- `.claude/ukit/runtime/hook-input.sh`, `.claude/ukit/runtime/hook-input.mjs`, `templates/.claude/ukit/runtime/hook-input.*` — staging fixes only.
- `tests/hooks/**` — new/extended regression tests (this lane owns `tests/hooks/**` in wave 3; assertions needing `tests/handoff/**` go through lane D per PLAN cross-lane rules).
- Foreign-set files ONLY when a lane-A row's `Cross-lane files:` field grants them (SPEC §6 lane-assignment rules) — majority-ownership rule.
- `docs/AI_HANDOFF/BUGS-2.6.2.md` — status/commit fields of own rows only (edit protocol from TASK-053).

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro test RED before fix, GREEN after | mechanism from the register row reproduced in a temp-dir/fake-hook fixture | register row evidence |
| 2 | edge (contract) | announcement fixes emit exact SPEC §8 JSON | `systemMessage` / `permissionDecisionReason` / `decision.reason` byte-asserted; silent exits only for irrelevant events | emitted stdout fixture |
| 3 | edge (isolation) | diff touches only register-listed files | `git diff --name-only` subset of Target Files + register Surface paths | post-fix diff |
| 4 | edge (staging race) | slow-producer truncation bounded + announced | staged payload cut at deadline yields degrade notice, not silent wrong-output | synthetic slow stdin producer |
| 5 | regression | lane suite slice green | `yarn test tests/hooks` + `yarn test:liveness` pass; C19 posture suites unaffected | full lane slice |

## Test Files

- `tests/hooks/hookInputBounds.test.js` (extend if staging fix confirmed) — or per-bug `tests/hooks/<name>.test.js` created by executor.

## Verification Commands

```bash
yarn test tests/hooks
yarn test:liveness
bash -n .claude/hooks/*.sh templates/.claude/hooks/*.sh
```

## Acceptance Criteria

- [ ] Every Lane-A register row at `fixed` with test name + commit recorded.
- [ ] Announcement fixes byte-assert SPEC §8 shapes.
- [ ] Template + installed mirror edited together; parity suites green.
- [ ] No diff outside register-listed files (precision requirement).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-053

## Interfaces

- Consumes: `BUGS-2.6.2.md` rows `Lane: A` (Status, Surface, Root cause, Fix spec, Regression test fields).
- Produces: `fixed` register rows; SPEC §8-compliant emissions for lane-A paths; consumed by TASK-058 gate.

---

## Discussion

(chưa có comment)
