# TASK-007 — Task Router v1 + config defaults (router.js, runtimeConfig)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §6, §9
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Implement the rule-based Task Router (`none|peek|targeted|explore|impact|deep_flow|analogy` per SPEC §6 rules table) and add the namespaced `codeIntel.*`/`memoryV2.*` config defaults + validation (SPEC §9) in `runtimeConfig.js` + shipped template.

## Target Files

- `src/core/codeintel/router.js` — NEW: `routeTask`, `ROUTER_MODES`; first-match rules per SPEC §6.
- `src/core/runtimeConfig.js` — MODIFIED: `buildDefaultRuntimeConfig` gains `codeIntel`/`memoryV2` blocks (SPEC §9 values); validation errors for bad types/levels.
- `templates/ukit/storage/config.json` — MODIFIED: ship same two blocks (additive keys only; `{{ukit.version}}` untouched).
- `tests/core/taskRouter.test.js` — NEW.
- `tests/core/runtimeConfig.test.js` — MODIFIED: add config-default + validation cases.

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | "fix typo in README label" → `none`; "TypeError: x is not a function in store.js" (+hasError) → `impact`; "where is auth handled?" → `explore` | modes + non-empty `reasons` | prompt-only inputs |
| 2 | edge | `flags.mode:'peek'` overrides everything; unknown forced mode → error/`explore` fallback | forced mode wins / graceful fallback | `{flags:{mode:'peek'}}`, `{flags:{mode:'bogus'}}` |
| 3 | edge | empty prompt → `explore` fallback (never crash); `none` result has `budget:0` | `mode:'explore'`; `budget:0` | `''`, trivial input |
| 4 | unit | `codeIntel.budgets` respected: `targeted` budget = configured value | `budget===cfg.budgets.targeted` | config override fixture |
| 5 | edge | invalid `codeIntel.freshness.guardLevel:'L9'` / non-boolean `enabled` → `inspectRuntimeConfig` errors | error lines present | bad config.json fixture |

## Test Files

- `tests/core/taskRouter.test.js`, `tests/core/runtimeConfig.test.js`

## Verification Commands

```bash
yarn test tests/core/taskRouter.test.js tests/core/runtimeConfig.test.js tests/core/runtimeConfigMergeSafety.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Rules evaluated top→bottom first-match; `ROUTER_MODES` frozen; no model calls.
- [ ] Config keys purely additive — `runtimeConfigMergeSafety` stays green (ukit-update safety).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `loadRuntimeConfig`/`inspectRuntimeConfig` (`src/core/runtimeConfig.js`).
- Produces: `routeTask({prompt,hasError?,filesHinted?,flags?}) → {mode,reasons,budget,depth}`, `ROUTER_MODES` (SPEC §6); `codeIntel.*`/`memoryV2.*` defaults (SPEC §9). Used by TASK-010, TASK-011, bench harness.

---

## Discussion

(chưa có comment)
