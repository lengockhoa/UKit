# TASK-066 — Lane-B fixes: runtime/index/storage bugs + R1 residual (compact-threshold + execution-ledger)

- Status: `in_progress`
- Size: `L`
- Owner: `claude-code`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004/FR-005/FR-006/FR-007/FR-008, §6 lane B, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C22-*` row assigned `Lane: B` in `docs/AI_HANDOFF/BUGS-2.6.4.md` — runtime-module hangs, unbounded storage growth, lock/spawn gaps — PLUS the carried residual R1 (`compact-threshold.mjs:465` sync `readFileSync` inside the hardcap deadline + `execution-ledger.mjs` module-bottom `realpathSync` inside `isDirectRun()` — recorded :1685, live tree ~:1705; verify by mechanism, not line number). R1 fix requires the FR-007 caller-enumeration step BEFORE choosing sync→async vs pre-read-before-arming. One bug ↔ one RED regression test ↔ one fix ↔ one commit slice.

## Target Files

- `.claude/ukit/runtime/*.mjs` (except `hook-input.*`), `templates/.claude/ukit/runtime/**` (except `hook-input.*`) — per register `Surface:` rows; `compact-threshold.mjs` + `execution-ledger.mjs` (both copies) for R1.
- `.claude/ukit/index/*.mjs`, `templates/.claude/ukit/index/**` — per register rows.
- `templates/.omp/**` EXCEPT `config.yml` (lane D owns), `.omp/**` EXCEPT `config.yml` — per register rows.
- `.ukit/storage/**` EXCEPT `config.json` (lane D owns) — per register rows (tee bound, backups prune, ledger/lock/payload/vision/memory bounds).
- `.claude/ukit/*.json` top-level state files (incl. `*.lock`) — per register rows.
- `tests/liveness/**` except `classifyHang.test.js` (lane C owns) — new/extended regression tests.
- Foreign-set files ONLY when a lane-B row's `Cross-lane files:` field grants them (SPEC §6); the R1 fix may need caller files inside `.claude/hooks/*.sh` (e.g. `context-hardcap-gate.sh`) — if so the row's `Cross-lane files:` grant MUST name them explicitly before edit.
- `docs/AI_HANDOFF/BUGS-2.6.4.md` — status/commit fields of own rows only (edit protocol from TASK-064).

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro test RED before fix, GREEN after | mechanism from the register row reproduced in a temp-dir/stubbed fixture | register row evidence |
| 2 | happy (R1) | stalled-fs capacity read inside `context-hardcap-gate` deadline | injected blocking capacity-file read → gate deadline still fires + process exits; `buildCompactThresholds` callers all functional after chosen fix | stubbed fs fixture; caller census from TASK-061/063 audits |
| 3 | edge (convergence) | growth bound actually reached | for each fixed bound: deterministic trigger (not only probabilistic), bound holds when writes stop; expected drain stated in code comment | synthetic N-file backlog fixture |
| 4 | edge (isolation) | diff touches only register-listed files | `git diff --name-only` subset of Target Files + register Surface paths incl. granted `Cross-lane files:` | post-fix diff |
| 5 | edge (API-blast-radius) | R1 signature change updates every caller | caller census → each call site `await`s the async API (or pre-read wired); zero stale sync callers; `node --check` clean on every touched module | census list |
| 6 | regression | lane suite slice green | `yarn test tests/liveness` + `yarn test tests/index` pass; C21 bound suites unaffected | full lane slice |

## Test Files

- `tests/liveness/c22LaneBFixes.test.js` (or per-bug `tests/liveness/<name>.test.js` / `tests/index/<name>.test.js` created by executor) — per SPEC §11.

## Verification Commands

```bash
yarn test tests/liveness
yarn test tests/index
node --check .claude/ukit/runtime/*.mjs .claude/ukit/index/*.mjs
bash -n .claude/hooks/context-hardcap-gate.sh   # if granted for R1 caller fix
```

## Acceptance Criteria

- [ ] Every Lane-B register row at `fixed` with test name + commit recorded (incl. the R1 row with chosen posture documented).
- [ ] R1: caller enumeration attached to the row (Discussion or Fix spec); zero stale sync callers remain; hardcap deadline verified firing under stalled-fs.
- [ ] Growth fixes: deterministic bound trigger + documented convergence; no O(n) hot-path scan beyond cap.
- [ ] Template + installed mirror edited together; parity suites green.
- [ ] No diff outside register-listed + granted files.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-064

## Interfaces

- Consumes: `BUGS-2.6.4.md` rows `Lane: B`; the R1 row (`Source: carried C21 residual`); caller census from `audit/lane-b-runtime.md` + `audit/lane-d-wiring.md`.
- Produces: `fixed` register rows; possibly async `buildCompactThresholds` signature (recorded in row Fix spec — any exported signature change must name every updated call site); consumed by TASK-069 gate.

---

## Discussion

(chưa có comment)

---
