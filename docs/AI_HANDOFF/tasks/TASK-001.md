# TASK-001 — Runtime config foundations: decisionPlane, continuity, learning, experiments blocks

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-008, FR-015, FR-018, FR-021; §6 Backend; §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Add the four new additive config blocks (`decisionPlane`, `continuity`, `learning`, `experiments`) with defaults, stage-key validation, and shipped-template parity so every later C52 task consumes real config instead of inventing keys.

## Target Files

- `src/core/runtimeConfig.js` — add `decisionPlane`, `continuity.resumableRun`, `learning.candidates`/`learning.overlays`, `experiments.deliberation`/`experiments.dynamicWorkflow` defaults + validation (stage enum reuse `VALID_ROUTE_STAGES`; absent→`off`, malformed→`off`).
- `template_project/ukit/storage/config.json` — ship the same defaults (parity).

## Progress

<!-- milestone entries appended by executor -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `buildDefaultRuntimeConfig()` exposes all four blocks with spec defaults | `decisionPlane.stage==='off'`, `decisionPlane.enabled===true`, `checkpoints.default==='unic-decision/laya-multilingual'`, `continuity.resumableRun.stage==='off'`, `learning.candidates.minOccurrences===3`, `experiments.deliberation.enabled===false`, `experiments.dynamicWorkflow.enabled===false` | default config |
| 2 | edge (absent/malformed) | absent stage key → `off`; `stage:'bogus'` → validation error | resolver returns `off` for missing; validator rejects non-enum stage | config without/with bad stage |
| 3 | edge (boundary) | `decisionPlane.maxStateTokens` multilingual 1024 / english 512; `leaseChoices` [1,2,5,10]; `maxEnumLabels` 11 | exact values present | default config |
| 4 | edge (parity) | shipped `template_project/ukit/storage/config.json` carries the same new blocks | deep-equal on the new subtrees | shipped template |

## Test Files

- `tests/core/runtimeConfig.test.js` — extend (defaults + validation cases).
- `tests/consistency/runtimeConfigParity.test.js` — extend (shipped-template parity for new blocks).

## Verification Commands

```bash
yarn test tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/core/runtimeConfigCompactDefault.test.js tests/core/runtimeConfigMergeSafety.test.js tests/core/runtimeConfigVersion.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] `runtimeConfigParity` green — shipped template carries the new blocks.
- [ ] No existing config key renamed or repurposed.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — first task; reads only existing `VALID_ROUTE_STAGES` + validator shape in `src/core/runtimeConfig.js`.
- Produces: `buildDefaultRuntimeConfig()` → `{ decisionPlane:{enabled,stage,logicalModel,checkpoints:{default,english,unknownLanguage},timeoutMs,maxStateTokens:{multilingual,english},maxEnumLabels,maxBatchQuestions,preflightRequired,portableReasoningEfforts,leaseChoices,cachePolicy,circuitBreaker,families}, continuity:{resumableRun:{stage}}, learning:{candidates:{stage,minOccurrences},overlays:{stage}}, experiments:{deliberation:{enabled},dynamicWorkflow:{enabled,maxAttemptsPerFailure,noProgressCap}} }`; `validateRuntimeConfig` rejects non-enum stages.

---

## Discussion

(chưa có comment)

---
