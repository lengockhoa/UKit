# TASK-065 — Lane-A fixes: hook scripts, stdin staging, announcements, R2 residual

- Status: `in_progress`
- Size: `L`
- Owner: `claude-code`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003/FR-004/FR-007/FR-008, §8 output contract, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C22-*` row assigned `Lane: A` in `docs/AI_HANDOFF/BUGS-2.6.4.md` — hook-level hangs, stdin-staging races, silent blocking/degrade exits, deadline-escaped awaits — PLUS the carried residual R2 (`handoff-resume.sh` sync `readFileSync`/`existsSync` inside its own 3000ms deadline → convert to `fsp` async per the C21-04 pattern). One bug ↔ one RED regression test ↔ one fix ↔ one commit slice.

## Target Files

- `.claude/hooks/*.sh`, `templates/.claude/hooks/*.sh` — per register `Surface:` rows only; `handoff-resume.sh` (both copies) for R2.
- `.claude/ukit/runtime/hook-input.sh`, `.claude/ukit/runtime/hook-input.mjs`, `templates/.claude/ukit/runtime/hook-input.*` — staging fixes only.
- `tests/hooks/**` — new/extended regression tests (this lane owns `tests/hooks/**` in wave 3; assertions needing `tests/handoff/**` go through lane D per cross-lane rules).
- Foreign-set files ONLY when a lane-A row's `Cross-lane files:` field grants them (SPEC §6 lane-assignment rules).
- `docs/AI_HANDOFF/BUGS-2.6.4.md` — status/commit fields of own rows only (edit protocol from TASK-064).

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro test RED before fix, GREEN after | mechanism from the register row reproduced in a temp-dir/fake-hook fixture | register row evidence |
| 2 | happy (R2) | stalled-fs RUN.md/INPUT read inside `handoff-resume.sh` deadline | injected blocking `fsp.readFile` → node block still self-terminates within its deadline; no silent sync-read wedge | stubbed fs fixture (C21-04 test pattern) |
| 3 | edge (contract) | announcement fixes emit exact SPEC §8 JSON | `systemMessage` / `permissionDecisionReason` / `decision.reason` byte-asserted; silent exits only for irrelevant events | emitted stdout fixture |
| 4 | edge (isolation) | diff touches only register-listed files | `git diff --name-only` subset of Target Files + register Surface paths | post-fix diff |
| 5 | edge (deadline) | converted `await fsp.*` still inside armed deadline | deadline fires + `process.exit` reached when only the fsp op is pending | injected stalled-fs |
| 6 | regression | lane suite slice green | `yarn test tests/hooks` + `yarn test:liveness` pass; C21 announce-shim suites unaffected | full lane slice |

## Test Files

- `tests/hooks/c22LaneAFixes.test.js` (or per-bug `tests/hooks/<name>.test.js` created by executor) — per SPEC §11; extend `tests/hooks/hookInputBounds.test.js` if a staging fix is confirmed.

## Verification Commands

```bash
yarn test tests/hooks
yarn test:liveness
bash -n .claude/hooks/*.sh templates/.claude/hooks/*.sh
```

## Acceptance Criteria

- [ ] Every Lane-A register row at `fixed` with test name + commit recorded (incl. the R2 row).
- [ ] Announcement fixes byte-assert SPEC §8 shapes.
- [ ] Template + installed mirror edited together; parity suites green.
- [ ] No diff outside register-listed files (precision requirement).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-064

## Interfaces

- Consumes: `BUGS-2.6.4.md` rows `Lane: A` (Status, Surface, Root cause, Fix spec, Regression test fields); the R2 row (`Source: carried C21 residual`).
- Produces: `fixed` register rows; SPEC §8-compliant emissions for lane-A paths; consumed by TASK-069 gate.

---

## Discussion

(chưa có comment)

---
