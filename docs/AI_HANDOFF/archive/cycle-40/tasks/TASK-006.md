# TASK-006 — Hook budget + outer-timeout margin guard (P5 + P6 residual)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-009, §14 (P5/P6 decisions)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Land the proportionate P5 fix (budget cap + documented ".mjs-first" convention) and the
P6 residual (enforce outer ≥ Σ:N + 10s margin so a forgotten timeout update fails loudly;
document why env knobs cannot violate the invariant on all-declared chains).

## Target Files

- `tests/hooks/hookChainBudget.test.js` — NEW guard test (sole owner)
- `docs/UKIT_INTERNALS.md` — new "Hook budget" section (cap 8, +10s margin,
  hot-path advisory → `.mjs` module step, env-knob invariant note)
- (do NOT touch `tests/hooks/chainTimeoutSuffixes.test.js` — `SCRIPT_ARG_RE` `.mjs`
  extension already landed in TASK-005; consume it read-only for margin assertions)

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | every group (template rendered + installed): `outer ≥ Σ(:N) + 10` | pass on real settings | real settings |
| 2 | unit | step count per group ≤ 8; every arg (`.sh` and `.mjs`) carries `:N` > 0 | pass on real settings | real settings |
| 3 | edge | settings↔bridge mirror: HOOK_EVENT_MAP lists equal settings chain args per event/matcher | 1:1 equality | bridge import + settings parse |
| 4 | regression | mutation: outer shrunk below Σ+10 → fails; 9th step → fails; dropped suffix on `.mjs` arg → fails | collectMismatches non-empty | mutated fixtures |

## Test Files

- `tests/hooks/hookChainBudget.test.js` (new — sole owner)
- `tests/hooks/chainTimeoutSuffixes.test.js` (TASK-005 owns; must stay green)

## Verification Commands

```bash
yarn test tests/hooks/hookChainBudget.test.js tests/hooks/chainTimeoutSuffixes.test.js \
  tests/hooks/hookChainConsolidation.test.js tests/hooks/ompHookBridge.test.js
```

## Acceptance Criteria

- [ ] All Test Cases PASS (RED first for mutation cases).
- [ ] UKIT_INTERNALS "Hook budget" section written (concise — convention, not essay).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-005 (final settings.json + bridge shape must exist)

## Interfaces

- Consumes: `HOOK_EVENT_MAP`, `FAIL_CLOSED_SCRIPTS`, `ADVISORY_SCRIPTS` exports from
  `templates/.omp/hooks/pre/ukit-bridge.js`; `renderTemplateString` +
  `loadShippedCompactBudget` (same pattern as `chainTimeoutSuffixes.test.js`).
- Produces: guard enforcing the contract TASK-005 wired — prevents silent future drift.

## Executor Report

- **PASS** — commit `a29562cc` on `handoff/task-006`.
- Files changed: `tests/hooks/hookChainBudget.test.js` (new, 6 tests), `docs/UKIT_INTERNALS.md` (+ "Hook budget" section).
- Guard structure: `collectMismatches(settings)` enforces ≤8 steps/group, every `.sh|mjs` arg carries `:N > 0`, outer ≥ Σ:N + 10s; reused for mutation fixtures (shrunk outer, 9th step, dropped `.mjs` suffix). Bridge mirror asserts `HOOK_EVENT_MAP` == settings chain args 1:1 for all 9 event/matcher lanes incl. `session.compacting` + `session_start`.
- Tests: 6/6 new PASS; verification suite 130/130 PASS (`hookChainBudget` + `chainTimeoutSuffixes` + `chainWiringModuleSteps` + `hookChainConsolidation` + `ompHookBridge`).
- Note: worktree lacked gitignored `.claude/` + `.omp/` installed copies; copied from main repo for the installed-settings tests (not committed).

## Reviewer Verdicts
- opus-r1: APPROVED-WITH-MINOR — margin math verified on real settings, mutations non-vacuous, INTERNALS claims confirmed; findings: (1) SCRIPT_ARG_RE only sees quoted hooks/ paths — future unquoted step skipped; (2) MIRROR_MAP hardcoded — no key-set equality vs HOOK_EVENT_MAP; (3) groupArgs single-hook-entry assumption; (4) installed settings read unconditionally — fails on fresh clone pre-install; (5) fractional :N suffix under-counted.
- EXECUTOR_MODEL: claude-sonnet-4-6
- REVIEWER_MODEL: claude-opus-4-6 (unic-smart)
