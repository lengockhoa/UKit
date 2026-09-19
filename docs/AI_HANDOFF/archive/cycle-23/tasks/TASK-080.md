# TASK-080 — Lane-D fixes: wiring/manifest/handoff-state bugs

- Status: `cancelled_superseded` (lane D assigned 0 rows by TASK-076 merge gate — all residual findings reassigned to lanes A–C; superseded per SPEC §14)
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003/FR-004/FR-007/FR-008, §6 lane D, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C23-*` row assigned `Lane: D` in `docs/AI_HANDOFF/BUGS-2.6.5.md` — settings.json registration/timeout budget fixes, manifest coverage gaps, omp `config.yml` chain-budget fixes, config-default drift, RUN.md consumer semantics, and `tests/handoff/**` assertions written from other lanes' recorded specs. One bug ↔ one RED regression test ↔ one fix ↔ one commit slice. If the gate assigned this lane zero rows → `cancelled_superseded` per SPEC §14.

## Target Files

- `.claude/settings*.json`, `templates/.claude/settings*.json` — per register `Surface:` rows.
- `templates/.omp/config.yml`, `.omp/config.yml` — per register rows.
- `manifests/**` — per register rows.
- `docs/AI_HANDOFF/RUN.md` (semantics only — not the live cursor), `.ukit/storage/config.json` — per register rows.
- `tests/manifest/**`, `tests/consistency/**`, `tests/handoff/**` — new/extended regression tests (incl. assertions other lanes spec'd in their rows).
- Foreign-set files ONLY when a lane-D row's `Cross-lane files:` field grants them (SPEC §6).
- `docs/AI_HANDOFF/BUGS-2.6.5.md` — status/commit fields of own rows only (edit protocol from TASK-076).

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro test RED before fix, GREEN after | mechanism from the register row reproduced | register row evidence |
| 2 | edge (budget) | timeout fixes keep margin invariant | registered timeout > stage + Σ sequential block deadlines + margin for EVERY hook on both settings files (consistency suite covers all, not just the fixed one) | settings + deadline map |
| 3 | edge (parity) | config/manifest changes keep schema + template parity | `config.json` template↔installed key parity; manifest coverage tests green | parity suites |
| 4 | edge (isolation) | diff touches only register-listed files | `git diff --name-only` subset of Target Files + register Surface paths incl. granted `Cross-lane files:` | post-fix diff |
| 5 | regression | lane suite slice green | `yarn test tests/manifest tests/consistency tests/handoff` passes; C22 wiring suites unaffected | full lane slice |

## Test Files

- `tests/consistency/c23LaneDFixes.test.js` (or per-bug `tests/{manifest,consistency,handoff}/<name>.test.js` created by executor) — per SPEC §11.

## Verification Commands

```bash
yarn test tests/manifest tests/consistency tests/handoff
node -e "JSON.parse(require('fs').readFileSync('.claude/settings.json','utf8')); JSON.parse(require('fs').readFileSync('.ukit/storage/config.json','utf8'))"
git diff --name-only        # isolation check vs register rows
```

## Acceptance Criteria

- [ ] Every Lane-D register row at `fixed` with test name + commit recorded.
- [ ] Timeout/budget fixes: margin invariant holds for every registered hook, not just touched ones.
- [ ] Config/manifest parity green; template + installed mirror edited together.
- [ ] No diff outside register-listed + granted files.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-076

## Interfaces

- Consumes: `BUGS-2.6.5.md` rows `Lane: D` (+ `Cross-lane files:` grants); `audit/lane-d-wiring.md` + `audit/lane-e-residual.md` evidence; test specs other lanes recorded in their rows for `tests/handoff/**`.
- Produces: `fixed` register rows; consumed by TASK-081 gate.

---

## Discussion

(chưa có comment)

---


## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: swe-2-medium
- EXECUTOR_SUBAGENT: orchestrator (in-line bookkeeping)
- Evidence: `docs/AI_HANDOFF/BUGS-2.6.5.md` contains zero `Lane: D` rows (register: A=5, B=8, C=2). TASK-076 assigned lane-D candidates to owner lanes instead.
- Verification Output: `grep -c "Lane: D" BUGS-2.6.5.md` → 0 row assignments.
- Status: PASS (no work required — cancelled_superseded)
