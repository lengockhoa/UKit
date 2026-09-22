# TASK-004 — Memory flag cleanup (autoCapture, maxInjectionTokens clamp)

- Status: `approved`
- Size: `S`
- Owner: `-`
- Reviewer: `devin/swe-2`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 T6
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-008; §7 data & state; §11 compatibility
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Remove the dead `memory.autoCapture` flag (no consumer anywhere) and make
`memory.maxInjectionTokens` honest: today the config default is 1000 but
`reinject-context.mjs` clamps to [160, 320], so the knob silently does nothing
above 320. Chosen fix (SPEC §15): widen the clamp to [160, 640] and lower the
default to 320 — default behavior unchanged, the knob becomes real.

## Target Files

- `src/core/runtimeConfig.js` + `templates/ukit/storage/config.json` + `.ukit/storage/config.json`
  — remove `autoCapture` from `memory` defaults (:206) + validation (:550) +
  both config.json copies + `_help.memory.autoCapture`; `maxInjectionTokens`
  default 1000 → 320; `_help.memory.maxInjectionTokens` states the real clamp
  range (160–640).
- `templates/.claude/ukit/runtime/reinject-context.mjs` + `.claude/ukit/runtime/reinject-context.mjs` (byte-identical mirror)
  — clamp at :146 `Math.min(320, ...)` → `Math.min(640, ...)`, fallback `|| 320`.
- `tests/cli/memoryCommand.test.js` + `tests/cli/doctorCommand.test.js` + `tests/cli/statusCommand.test.js`
  — drop `autoCapture` from expected config fixtures (:26/:226, :74, :54);
  update `maxInjectionTokens` expectations to 320.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `buildDefaultRuntimeConfig().memory` has no `autoCapture`; `maxInjectionTokens === 320` | key absent, default 320 | default build |
| 2 | edge (boundary) | reinject clamp honors config inside [160, 640] | config 500 → effective 500; config 1000 → 640; config 10 → 160 | reinject-context hook run with each config |
| 3 | edge (compat) | old config still carrying `autoCapture: true` validates clean | `validateRuntimeConfig` returns no error for the unknown key (tolerated, not validated) | config object with legacy key |
| 4 | regression | `ukit memory` CLI fixtures no longer pin `autoCapture`; doctor/status/memory tests pass without it | 3 CLI test files green after fixture update | updated fixtures |

## Test Files

- `tests/core/runtimeConfig.test.js` — cases 1, 3.
- `tests/hooks/reinjectContextHook.test.js` — case 2 (existing harness writes config per test).
- `tests/cli/memoryCommand.test.js`, `tests/cli/doctorCommand.test.js`, `tests/cli/statusCommand.test.js` — case 4 fixture updates.

## Verification Commands

```bash
yarn test tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/hooks/reinjectContextHook.test.js tests/cli/memoryCommand.test.js tests/cli/doctorCommand.test.js tests/cli/statusCommand.test.js tests/consistency/templateParity.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] `grep -rn "autoCapture" src/ templates/ tests/` returns zero hits (excluding docs/AI_HANDOFF).
- [ ] Clamp honors config within [160, 640]; `_help` text states the range.
- [ ] `templates/.claude/ukit/runtime/reinject-context.mjs` ↔ `.claude/ukit/runtime/reinject-context.mjs` byte-identical.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (shares `src/core/runtimeConfig.js` + `templates/ukit/storage/config.json` + `.ukit/storage/config.json` — must land after TASK-001 to avoid same-wave file collision)

## Interfaces

- Consumes: TASK-001's `tokenPipeline` additions in the same files (edit disjoint keys — `memory.*` vs `tokenPipeline.*`).
- Produces: `config.memory.maxInjectionTokens` semantics — honored within [160, 640], default 320; `memory.autoCapture` gone (unknown-key tolerant).

---

## Discussion

### 2026-09-22 · planner · devin/swe-2
`autoCapture` has zero consumers — grep finds it only in config defaults, the shipped/live config.json, `_help`, and 3 CLI test fixtures. Removal is safe; validation must simply stop requiring it (unknown keys are already tolerated). The clamp choice (widen vs document) is resolved per SPEC §15: widen to [160, 640] + default 320 — a doc-only fix would leave the knob permanently misleading.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: C45T004
- RED_OUTPUT: `AssertionError: expected { enabled: true, …(7) } to not have property "autoCapture"` (tests/core/runtimeConfig.test.js:584) and `expect(honored).toContain(skillSignalLine)` failing at tests/hooks/reinjectContextHook.test.js:1069 under the old [160,320] clamp (config 500 still dropped the 230-token non-anchor line).

### Changes

- `src/core/runtimeConfig.js`: removed `memory.autoCapture` default and its `pushBooleanError` validation line; `maxInjectionTokens` default 1000 → 320.
- `templates/ukit/storage/config.json` + `.ukit/storage/config.json`: dropped `memory.autoCapture` and `_help.memory.autoCapture`; `maxInjectionTokens` 1000 → 320; `_help.memory.maxInjectionTokens` now states the real clamp range (160–640).
- `templates/.claude/ukit/runtime/reinject-context.mjs` + `.claude/ukit/runtime/reinject-context.mjs`: clamp `Math.min(320, …)` → `Math.min(640, …)`; fallback stays `|| 320`. Mirrors verified byte-identical (`diff -q` → IDENTICAL).
- `tests/cli/{memoryCommand,doctorCommand,statusCommand}.test.js`: dropped `autoCapture` from fixtures; doctor/status `maxInjectionTokens` 1000 → 320 (memoryCommand keeps its deliberate non-default 120).
- New tests: `tests/core/runtimeConfig.test.js` describe 'memory defaults (TASK-004)' (cases 1, 3); `tests/hooks/reinjectContextHook.test.js` 'honors memory.maxInjectionTokens inside [160, 640] and clamps outside it' (case 2 — uses a ~230-token non-anchor 'Recent skill signals' line; anchors are force-included and cannot observe the clamp).

### Discussion note (clamp choice)

Confirmed planner resolution per SPEC §15: clamp widened to [160, 640], default 320. Doc-only alternative rejected — it would leave the knob permanently misleading.

### Verification

`yarn test tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/hooks/reinjectContextHook.test.js tests/cli/memoryCommand.test.js tests/cli/doctorCommand.test.js tests/cli/statusCommand.test.js tests/consistency/templateParity.test.js` → 7 files, 163 tests, all passed.

`grep -rn "autoCapture" src/ templates/ tests/` → zero hits outside the new compat test (case 3 requires the literal key to prove unknown-key tolerance).

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2 (same model as executor — permitted via human-approved Model-Tier Guard Override, PLAN.md §162)
EXECUTOR_MODEL: devin/swe-2
VERIFICATION_RERUN:
  command: yarn test tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/hooks/reinjectContextHook.test.js tests/cli/memoryCommand.test.js tests/cli/doctorCommand.test.js tests/cli/statusCommand.test.js tests/consistency/templateParity.test.js
  result: 163 pass / 0 fail (7 files)
TEST_PLAN_COVERAGE: all-followed — 4/4 cases: defaults (no autoCapture, 320), clamp boundary (500 honored / 1000→640 / 10→160 via real hook runs), legacy-key tolerance, CLI fixture updates. RED_OUTPUT is a real assertion excerpt.
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved
NOTES: Verified independently — `grep -rn autoCapture src/ templates/ tests/` hits only the compat test; reinject-context.mjs mirrors byte-identical (diff -q); live .ukit/storage/config.json memory block matches (other drift is pre-existing advisor-key removal + version placeholder, unrelated). Clamp test correctly uses a non-anchor line so the clamp is actually observable.
