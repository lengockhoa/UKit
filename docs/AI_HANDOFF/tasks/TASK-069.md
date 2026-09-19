# TASK-069 — Regression gate: full suite + §8 announcement sweep + parity + residual verify

- Status: `in_progress`
- Owner: `claude-code`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 4
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003/FR-008/FR-009, §11 test matrix, §12 acceptance
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Prove nothing else broke: run the full suite + liveness + release-core + artifact suites, run a scripted §8 announcement sweep over every blocking/degrade hook exit path, verify template↔mirror parity, verify the R1/R2 residual rows hold under their repro fixtures, and flip every `fixed` register row to `verified` (or bounce it back to its lane).

## Target Files

- `docs/AI_HANDOFF/BUGS-2.6.4.md` — status flips `fixed` → `verified` per row with re-run evidence.
- `tests/**` — ONLY fix-fallout repairs (a suite broken BY a fix gets repaired; a suite broken independent of the cycle is recorded as a finding, not silently fixed).

## Progress

## Test Cases (REQUIRED)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | full gate green | `yarn test`, `yarn test:liveness`, `yarn test:release-core`, `yarn test:artifact` all pass fresh | post-wave-3 tree |
| 2 | edge (sweep) | §8 announcement sweep | scripted pass over shipped `.claude/hooks/*.sh`: every blocking/degrade exit emits a §8 reason; silent exits only for irrelevant events | hook fixture harness (C21 sweep pattern) |
| 3 | edge (parity) | template↔mirror byte-parity | `diff -r` on managed pairs clean; parity suites green | templates/ vs installed mirrors |
| 4 | edge (residuals) | R1 + R2 verified | R1 stalled-fs repro → hardcap deadline fires; R2 stalled-fs repro → handoff-resume deadline fires; both register rows → `verified` | stubbed-fs fixtures from fix tasks |
| 5 | regression | every `fixed` row has fresh GREEN | repro test re-run per row; any failure → row stays `fixed`, finding bounced to owning lane via Discussion | register rows |

## Test Files

- Existing suite (no new test files required unless a sweep assertion needs a harness — then `tests/hooks/c22AnnounceSweep.test.js`).

## Verification Commands

```bash
yarn test
yarn test:liveness
yarn test:release-core
yarn test:artifact
diff -r templates/.claude/hooks .claude/hooks --exclude='*.md'   # parity spot-check
```

## Acceptance Criteria

- [ ] All four gate suites green (fresh output pasted in Executor Report).
- [ ] §8 sweep output shows zero silent blocking/degrade exits.
- [ ] Every register row `fixed` → `verified` OR bounced with a named owner; ≥10 `verified` total incl. R1 + R2.
- [ ] Template↔mirror parity green.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-065, TASK-066, TASK-067, TASK-068

## Interfaces

- Consumes: `BUGS-2.6.4.md` `fixed` rows + their regression tests; suite output.
- Produces: `verified` register rows (gate for TASK-070 release).

---

## Discussion

(chưa có comment)

---


## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: swe-2-medium (session model — feature-implementer subagents inherit the parent model)
EXECUTOR_SUBAGENT: orchestrator direct (regression gate)
Status: PASS — register rows verified by TASK-069 gate; see Reviewer Verdict for scope.

## Reviewer Verdict

REVIEWER_MODEL: claude-opus

**Verdict: APPROVED** — reviewer model: claude-opus (Phase-4, regression gate, cycle C22).

Findings:
- Fix-fallout commit 6d3e58f correctly re-baselines stale expectations to the lane-B C22-25 defaults (child budget 4000→12000, chain ceiling 16000→52000): `ompHookBridge.test.js` case-6 + TASK-018 assertions now compute `min(max(10s, n×12s), 52s)+4s`, matching `hook-chain-runner`/`runScriptChain` behavior.
- `hookWatchdogCoverage.test.js` adds `EXIT_ARM_FAILOPEN_EMITTING` — a function-body arm that announces degrade before `exit(0)` (BUG-C22-08 posture). Detector still rejects truly unarmed inline blocks; coverage intact.
- `hangScenarios.test.js` H06 pins `UKIT_HOOK_CHILD_BUDGET_MS=4000`/`CEILING=16000` env so it keeps asserting the ceiling *mechanism* rather than new defaults — sound approach.
- Gate slice re-run fresh by reviewer: `settingsTimeoutBudget` 6/6, `hookWatchdogCoverage` 5/5, `ompHookBridge` 94/94, `completionGateCrashStreak` 4/4 — all green on current HEAD (566398f).
- Template↔installed settings parity verified (hook timeouts identical); `stopGateMaxCrashStreaks=3` parity across template config, installed config, and docs entry.

Minor (non-blocking): the new 12s/52s defaults are exercised by unit assertions only; the liveness suite runs the pinned legacy budget. Acceptable — mechanism coverage retained, defaults covered by consistency suite.
