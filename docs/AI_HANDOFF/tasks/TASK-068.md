# TASK-068 — Lane-D fixes: wiring / manifest / settings / handoff-state bugs

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004/FR-007/FR-008, §6 lane D, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C22-*` row assigned `Lane: D` in `docs/AI_HANDOFF/BUGS-2.6.4.md` — settings registration/budget drift, manifest gaps, omp config parity, RUN.md `Phase:` consumer terminal-state bugs, config defaults drift. One bug ↔ one RED regression test ↔ one fix ↔ one commit slice.

## Target Files

- `.claude/settings*.json`, `templates/.claude/settings*.json` — registration/timeout fixes only.
- `templates/.omp/config.yml`, `.omp/config.yml` — this lane owns both exclusively.
- `manifests/**` — per register rows.
- `docs/AI_HANDOFF/RUN.md` — semantics fixes only (cursor/phase handling), per register rows.
- `.ukit/storage/config.json` — defaults drift fixes only.
- `tests/manifest/**`, `tests/consistency/**`, `tests/handoff/**` — this lane owns these trees in wave 3.
- Foreign-set files ONLY when a lane-D row's `Cross-lane files:` field grants them (SPEC §6 lane-assignment rules).
- `docs/AI_HANDOFF/BUGS-2.6.4.md` — status/commit fields of own rows only (edit protocol from TASK-064).

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro test RED before fix, GREEN after | mechanism from the register row reproduced | register row evidence |
| 2 | edge (terminal) | block-loop reaches loud terminal state | repeated-block fixture (stale cursor/dead consumer) → release-with-notice or block-with-instructions within configured cap; never unbounded | synthetic RUN.md/state fixture |
| 3 | edge (parity) | registration↔manifest↔template consistent | diff-based assertions: registered hook set == shipped set == manifest set; timeouts ≥ internal budgets | generated fixture |
| 4 | edge (isolation) | diff touches only register-listed files | `git diff --name-only` subset of Target Files + register Surface paths | post-fix diff |
| 5 | regression | lane suite slice green | `yarn test tests/manifest tests/consistency tests/handoff` pass | full lane slice |

## Test Files

- `tests/consistency/c22LaneDFixes.test.js` (or per-bug files under `tests/manifest/`, `tests/consistency/`, `tests/handoff/` created by executor) — per SPEC §11.

## Verification Commands

```bash
yarn test tests/manifest tests/consistency tests/handoff
diff <(grep -o 'hooks/[a-z-]*\.sh' .claude/settings.json | sort -u) <(ls .claude/hooks/*.sh | sed 's|.*/|hooks/|')
```

## Acceptance Criteria

- [ ] Every Lane-D register row at `fixed` with test name + commit recorded.
- [ ] Settings/manifest/omp-config diffs land on BOTH template and installed copies; parity suites green.
- [ ] RUN.md semantics fixes keep `Phase:` terminal states terminal (no new live-cursor interpretation).
- [ ] No diff outside register-listed + granted files.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-064

## Interfaces

- Consumes: `BUGS-2.6.4.md` rows `Lane: D`.
- Produces: `fixed` register rows; consumed by TASK-069 gate.

---

## Discussion

(chưa có comment)

---
