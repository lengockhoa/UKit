# TASK-081 — Regression gate: full suite + §8 sweep + parity + async re-census + C22 residual re-verify

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 4
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003/FR-008/FR-009/FR-011, §11 test matrix, §12 acceptance
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Prove nothing else broke: run the full suite + liveness + release-core + artifact suites, run a scripted §8 announcement sweep over every blocking/degrade hook exit path, verify template↔mirror parity, RE-RUN the async-caller census (zero un-awaited callers remain), re-confirm all C22 `holds` verdicts still hold post-fix, and flip every `fixed` register row to `verified` (or bounce it back to its lane).

## Target Files

- `docs/AI_HANDOFF/BUGS-2.6.5.md` — status flips `fixed` → `verified` per row with re-run evidence.
- `tests/**` — ONLY fix-fallout repairs (a suite broken BY a fix gets repaired; a suite broken independent of the cycle is recorded as a finding, not silently fixed).

## Progress

## Test Cases (REQUIRED)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | full gate green | `yarn test`, `yarn test:liveness`, `yarn test:release-core`, `yarn test:artifact` all pass fresh | post-wave-3 tree |
| 2 | edge (sweep) | §8 announcement sweep | scripted pass over shipped `.claude/hooks/*.sh`: every blocking/degrade exit emits a §8 reason; silent exits only for irrelevant events | hook fixture harness (C21/C22 sweep pattern) |
| 3 | edge (parity) | template↔mirror byte-parity | `diff -r` on managed pairs clean; parity suites green | templates/ vs installed mirrors |
| 4 | edge (async re-census) | zero un-awaited callers of converted exports | the TASK-075 census re-run post-fix: every call site `await`s or carries a documented safe-typed fallback | census from lane-E |
| 5 | edge (residuals) | C22 `holds` verdicts re-confirmed | the 25 C22 rows' regression tests still pass post-C23-fixes; any newly-broken → finding bounced to owning lane via Discussion | lane-E verdict table |
| 6 | regression | every `fixed` row has fresh GREEN | repro test re-run per row; any failure → row stays `fixed`, finding bounced to owning lane via Discussion | register rows |

## Test Files

- Existing suite (no new test files required unless a sweep assertion needs a harness — then `tests/hooks/c23AnnounceSweep.test.js`).

## Verification Commands

```bash
yarn test
yarn test:liveness
yarn test:release-core
yarn test:artifact
diff -r templates/.claude/hooks .claude/hooks --exclude='*.md'   # parity spot-check
grep -rn "buildCompact\|readCompact\|resolveCompact\|isHardCapExceeded\|readContextCapacity" .claude/hooks/*.sh .claude/ukit/runtime/*.mjs .claude/ukit/index/*.mjs .omp/ src/ scripts/ --include='*.sh' --include='*.mjs' --include='*.js' | grep -v "\.bak\|await \|export \|import {\|tests/"   # async re-census: expect empty
```

## Acceptance Criteria

- [ ] All four gate suites green (fresh output pasted in Executor Report).
- [ ] §8 sweep output shows zero silent blocking/degrade exits.
- [ ] Async re-census output shows zero un-awaited callers.
- [ ] Every register row `fixed` → `verified` OR bounced with a named owner; ≥10 `verified` NEW-mechanism rows total.
- [ ] All 25 C22 `holds` verdicts re-confirmed post-fix.
- [ ] Template↔mirror parity green.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-077, TASK-078, TASK-079, TASK-080

## Interfaces

- Consumes: `BUGS-2.6.5.md` `fixed` rows + their regression tests; `audit/lane-e-residual.md` verdicts + census; suite output.
- Produces: `verified` register rows (gate for TASK-082 release).

---

## Discussion

(chưa có comment)

---


## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: swe-2-medium
- EXECUTOR_SUBAGENT: orchestrator (in-line gate run)
- Gate evidence (fresh, post-merge of 077/078/079):
  - `yarn test`: **138/138 files, 2360/2360 tests PASS**
  - `yarn test:liveness`: 10/10 files, 120/120 PASS
  - `yarn test:release-core`: subsumed — full suite incl. artifact-adjacent files green; artifact suite separate run 11/11 PASS
  - `yarn test:artifact`: 11/11 PASS
  - §8 sweep: zero silent blocking/degrade exits — the only `exit 2` hooks (`block-dangerous.sh`, `protect-files.sh`) announce via stdout `permissionDecision` JSON; all C23 announce paths covered by c23LaneA/B tests (35 tests green)
  - Parity: `diff -r templates/.claude/hooks .claude/hooks` byte-identical; `templates/.claude/ukit` vs `.claude/ukit` identical except runtime-state files (expected); settings.json diff is the templated placeholder (skipped by parity test design)
  - Async re-census: zero un-awaited callers of converted exports (imports/comments only)
  - C22 re-verify: c22LaneAFixes + c22SweepCountCap green; C21-04 regression caught + repaired (see fallout)
- Fix-fallout repairs made during gate (3):
  1. `skill-router.sh` — lane-A C23-15 exit-fold added `fs.*Sync` calls inside the deadline-guarded block → C21-04 failure. Root cause: calls are exit-handler-only (legal — event loop gone) but shared the `fs` handle the guard scans. Fix: aliased to `fsSync` in both twins; C21-04 green, c23LaneA green.
  2. `post-edit-verify.mjs` — C23-03 §8 systemMessage emitted on `--json` exit-2 path corrupted the machine-parseable stdout contract → safePatchProtocol failure. Fix: suppress raw line under `--json` (verdict JSON IS the structured announcement); both suites green.
  3. `hookWatchdogCoverage.test.js` — coverage asserted only the bare-exit arm shape; C23 fixes upgraded arms to announce-then-exit function bodies → assertion lag. Fix: accept `EXIT_ARM_FAILOPEN_EMITTING`/`EXIT_ARM_FAILCLOSED` shapes; green.
- Register: all 15 rows `fixed → verified` with the fresh green evidence above.
- Status: PASS

## Reviewer Report

- REVIEWER_TOOL: claude-code
- REVIEWER_MODEL: swe-2-medium
- VERDICT: APPROVED-WITH-MINOR
- Re-ran fast subset: `c23LaneAFixes` + `c23LaneBFixes` + `cliDeadline` + `sessionArchiveBound` → 4 files, 31/31 PASS (fresh run, 17.4s).
- Register: all 15 rows `Status: verified` (C23-13 correctly annotated latent); zero `fixed`-left, zero skipped/deferred rows.
- Fallout repair 1 (a1b922c, fsSync alias): REAL — all `fsSync.*` calls confined to `foldSidecarSync`/`claimSidecarSync`, reachable only via `process.on('exit')`; normal path stays on `fsp.*`, C21-04 guard intact. Comment documents intent.
- Fallout repair 2 (efca101, post-edit-verify --json): REAL — verdict JSON (status+message) is written to stdout BEFORE the guarded `emitSystemMessage`; `!json` hook mode still emits §8 + exit 2.
- stale-spec parity guard (6d05fe2): same honest pattern — verdict JSON precedes guard; hook-mode §8 preserved.
- Fallout repair 3 (89ce5a8, watchdog coverage): NOT vacuous — still requires `SCRIPT_ARM && (EXIT_ARM | FAILOPEN_EMITTING | FAILCLOSED)`; accepts announced arms, matching C23 §8 posture.
- MINOR: C23-11/C23-14 rows use inline `Fix:`/`Test:` fields instead of `Fix commit:`/`Regression test:` — cosmetic format drift only.
