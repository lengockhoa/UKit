# TASK-057 — Lane-D fixes: wiring, manifest, handoff-state machinery

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004/FR-007/FR-008, §6 lane D, §8 contract, §13 migration
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C21-*` row assigned `Lane: D` in `docs/AI_HANDOFF/BUGS-2.6.2.md` — settings/manifest wiring defects, template↔installed drift that silences hooks, and handoff-state machinery that can block forever (prime suspect: stale `RUN.md` live cursor making the Stop gate reject every stop in later sessions).

## Target Files

- `.claude/settings.json`, `.claude/settings.local.json`, `templates/.claude/settings*.json`, `templates/.omp/config.yml`, `.omp/config.yml`, `manifests/**` — per register `Surface:` rows only. `templates/.omp/config.yml` is exclusively lane D's (carved out of lane B's `templates/.omp/**`).
- `docs/AI_HANDOFF/RUN.md` semantics (staleness/expiry contract text if the fix is docs-side; code-side fixes still land in the owning lane's files — coordinate via Discussion).
- `tests/manifest/**`, `tests/consistency/**`, `tests/handoff/**` — this lane owns these trees in wave 3.
- Foreign-set files ONLY when a lane-D row's `Cross-lane files:` field grants them (SPEC §6 lane-assignment rules) — majority-ownership rule.
- `docs/AI_HANDOFF/BUGS-2.6.2.md` — status/commit fields of own rows only.

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro RED → fix → GREEN | mechanism reproduced with fixture settings/manifest/state files | register row evidence |
| 2 | edge (terminal state) | stale live cursor cannot block forever | seeded stale RUN.md yields loud recovery or bounded block-with-instructions (SPEC FR-004) | synthetic stale cursor fixture |
| 3 | edge (drift) | wiring fixes cover both template and installed sides | parity/coverage suites assert template ≡ installed after fix | drift fixture |
| 4 | edge (reinstall) | fixes survive `ukit install` | managed-file overwrite reapplies wiring correctly on reinstall (SPEC §13) | install-pipeline fixture |
| 5 | regression | lane suite slice green | `yarn test tests/manifest tests/consistency tests/handoff` pass | full lane slice |

## Test Files

- `tests/manifest/settingsHookCoverage.test.js` (extend if wiring fix confirmed), `tests/consistency/*.test.js`, `tests/handoff/*.test.js` per bug.

## Verification Commands

```bash
yarn test tests/manifest tests/consistency tests/handoff
diff -rq templates/.claude/settings.json .claude/settings.json   # drift closed or explained
```

## Acceptance Criteria

- [ ] Every Lane-D register row at `fixed` with test name + commit recorded.
- [ ] Stale-cursor mechanism resolved: either proven-safe verdict stands, or fix gives it a loud terminal state.
- [ ] Wiring changes carried by manifest/install path — no manual user step (SPEC §13).
- [ ] No diff outside register-listed files.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-053

## Interfaces

- Consumes: `BUGS-2.6.2.md` rows `Lane: D`; lane-A register notes for assertions needing `tests/handoff/**`.
- Produces: `fixed` register rows; corrected wiring/state machinery; consumed by TASK-058 gate.

---

## Discussion

(chưa có comment)
