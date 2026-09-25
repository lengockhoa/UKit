# TASK-001 — G6: caller-wait promotion profile (selectWaitPolicy)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3 W1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G6-FR01/02, §4, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Pure `selectWaitPolicy(profile, operation, resources)` in
`src/core/agentRuntime/promotion.js`: decide caller wait semantics
(`foreground` vs `handle`) from an injected frozen `DurationProfile`
(SPEC §4). `handle` only for profile-declared long classes at non-`critical`
pressure; every other input → `foreground` + typed `reason`. Promotion
changes caller waiting semantics only — never spawns/signals an OS process.

## Target Files

- `src/core/agentRuntime/promotion.js` — new module.
- `tests/core/agentRuntime/promotion.test.js` — new test file.

## Progress

(milestone entries appended by executor per template)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | long-class op, normal pressure → `handle` | `{mode:'handle'}` frozen, `reason` names profile class + threshold | profile `{classes:{long:{promoteAfterMs:5000}}}`, op class `long`, pressure `normal` |
| 2 | unit | short-class op → `foreground` | `mode:'foreground'`, reason `class:short` (or `promoteAfterMs:null`) | same profile, op class `short` |
| 3 | edge | long-class op under `critical` pressure | `foreground`, reason `pressure:critical` | pressure `critical` |
| 4 | edge | missing/malformed/unknown profile or op class | `foreground`, typed reason (`profile:absent`\|`version`\|`class:unknown`); never throws/undefined | `profile=undefined`, `version:2`, `classes:{}` fixtures |
| 5 | edge | cold-start race: op already promoted once | second call deterministic identical result; no duplicate spawn/event (pure function — assert no injected side-effect fn called) | same inputs called twice; spy on injected now/emit |
| 6 | edge | result immutability | returned object frozen; profile input not mutated | deep-freeze assertion |

## Test Files

- `tests/core/agentRuntime/promotion.test.js` — all tests above.

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/promotion.test.js
yarn vitest run tests/core/agentRuntime/   # regression
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED→GREEN with real RED_OUTPUT).
- [ ] `handle` emitted ONLY for profile-declared long class at
  `normal`/`elevated` pressure; `critical` → `foreground` always.
- [ ] Malformed/absent/version-mismatch profile → `foreground`, typed
  reason, no throw.
- [ ] Pure module: no fs/config/model imports; profile injected frozen.
- [ ] No imports of resourcePolicy/evaluation; no supervisor edits in this
  task.

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- Status: implemented — `selectWaitPolicy` pure module + 10 tests, all green.
- RED: `Failed to load url ../../../src/core/agentRuntime/promotion.js` (module absent).
- VERIFY: `vitest run tests/core/agentRuntime/promotion.test.js` 10/10 PASS; `vitest run tests/core/agentRuntime/` 178/178 PASS.
- Notes: `handle` only for profile-declared `promoteAfterMs:number` class at non-critical pressure; typed foreground reasons (`profile:absent|profile:version|class:unknown|class:<name>|pressure:critical`); result frozen; no I/O/config/resourcePolicy/evaluation imports. node_modules symlinked to main repo for vitest (gitignored).

## Reviewer Verdict

- Verdict: `approved`
- REVIEWER_MODEL: devin/swe-2
- EXECUTOR_MODEL guard: same as reviewer — standing Model-Tier Guard Override (PLAN.md §Model-Tier Guard Override) recorded; proceeded.
- VERIFICATION_RERUN: `vitest run tests/core/agentRuntime/promotion.test.js` 10/10 PASS; `vitest run tests/core/agentRuntime/` 215/215 PASS.
- Notes: pure module (no I/O/config/cross-module imports); `handle` only for numeric `promoteAfterMs` class at non-critical pressure; typed foreground reasons; frozen results; all 6 TDD cases covered. No blocking issues.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C68 precedent). Reviewer independently re-ran Verification Commands.
