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

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:W1T001
- Status: PASS

### RED_OUTPUT

```
 ✓ tests/consistency/runtimeConfigParity.test.js (4 tests) 4ms   ← vacuous pass before presence pin; strengthened, then failed as expected
   × orchestration.permissionMode (TASK-008) > ships orchestration.permissionMode "unattended" in template and repo-local config.json   ← pre-existing env gap: gitignored .ukit/storage/config.json absent in fresh worktree; fixed by copying main repo file
   × C52 config blocks (TASK-001) > exposes all four blocks with spec defaults
   × C52 config blocks (TASK-001) > carries the spec boundary values verbatim
   × C52 config blocks (TASK-001) > resolves absent stage keys to "off" and stays valid on absent blocks
   × C52 config blocks (TASK-001) > rejects a non-enum stage on every new stage key
   × C52 config blocks (TASK-001) > rejects a non-object stage key naming the key itself
   × C52 config blocks (TASK-001) > accepts arbitrary family names with reserved stages
   × shipped runtime config parity (BUG-C21-17) > shipped template carries the C52 blocks identical to the code defaults
 Test Files  2 failed (2)
      Tests  7 failed | 69 passed (76)
```

### Verification Output

command: `yarn test tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/core/runtimeConfigCompactDefault.test.js tests/core/runtimeConfigMergeSafety.test.js tests/core/runtimeConfigVersion.test.js`

```
 ✓ tests/core/runtimeConfigCompactDefault.test.js (7 tests) 6ms
 ✓ tests/consistency/runtimeConfigParity.test.js (4 tests) 6ms
 ✓ tests/core/runtimeConfigMergeSafety.test.js (6 tests) 3ms
 ✓ tests/core/runtimeConfig.test.js (72 tests) 84ms
 ✓ tests/core/runtimeConfigVersion.test.js (5 tests) 4ms

 Test Files  5 passed (5)
      Tests  94 passed (94)
```

### Files changed

- `src/core/runtimeConfig.js` — hoisted `VALID_ROUTE_STAGES` to module scope (exported); added `resolveConfigStage(config, dottedPath)` (absent/malformed → `'off'`) and `pushStageError` helper; `buildDefaultRuntimeConfig` gained `decisionPlane` (UNIC_DECISION_SPEC §17 shape), `continuity.resumableRun`, `learning.candidates`/`learning.overlays`, `experiments.deliberation`/`experiments.dynamicWorkflow`; `validateRuntimeConfig` gained optional-present validators for all new blocks (non-enum stage → error naming the key).
- `template_project/ukit/storage/config.json` — shipped the same blocks for parity.
- `tests/core/runtimeConfig.test.js` — new `C52 config blocks (TASK-001)` describe (6 tests); updated `learning.*` defaults expectation for the two new sub-blocks.
- `tests/consistency/runtimeConfigParity.test.js` — new deep-equal parity test for the C52 blocks with a presence pin (guards vacuous `undefined` equality).

### Note

- `decisionPlane.timeoutMs=5000`, `maxBatchQuestions=8`, `circuitBreaker={failureThreshold:3, cooldownMs:30000}`, `experiments.dynamicWorkflow={maxAttemptsPerFailure:2, noProgressCap:3}` were unspecified in spec/task — chosen as conservative defaults; downstream tasks (TASK-002/012) consume them and can tighten.
- `decisionPlane.families` ships `{}` per UNIC_DECISION_SPEC §17; validator accepts arbitrary family names with enum-checked stages.
- Pre-existing failure `orchestration.permissionMode … repo-local config.json` was an environment gap (gitignored `.ukit/storage/config.json` absent in fresh worktree); resolved by copying the main repo's local config — not a code change.
- [reviewer-restored 2026-09-24] This report was appended by the executor inside the worktree (milestone `23801455` on `handoff/task-001`) but never reached main: the Phase 3c copy-back only copies dirty/untracked files, and the report was already committed in-worktree. Restored verbatim from the W1T001 transcript by reviewer R4T001.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/core/runtimeConfigCompactDefault.test.js tests/core/runtimeConfigMergeSafety.test.js tests/core/runtimeConfigVersion.test.js
  result: 94 pass / 0 fail (5 files) — fresh run on main HEAD 30e8d53b
TEST_PLAN_COVERAGE: all-followed — cases 1-4 implemented in tests/core/runtimeConfig.test.js `C52 config blocks` describe (6 tests, real assertions incl. boundary values + per-key malformed-stage matrix) and tests/consistency/runtimeConfigParity.test.js (deep-equal parity with presence pin). RED evidence: milestone commit 3cede8f5 contains test-only changes while src lacked the blocks (verified: 0 decisionPlane refs at that commit) — genuine RED→GREEN ordering.
FINDINGS:
  critical: none
  important: none
  minor:
    - docs/AI_HANDOFF/tasks/TASK-001.md — Executor Report was committed inside the worktree (milestone 23801455) and lost when the worktree was deleted; Phase 3c copy-back misses already-committed worktree changes. Restored verbatim above; orchestrator should copy task files unconditionally or have executors leave the report uncommitted.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Same-model review is covered by the human-approved Model-Tier Guard Override below (single-model harness). Diff is purely additive: no existing key renamed/repurposed; validator changes reuse the hoisted VALID_ROUTE_STAGES + pushStageError for both routing.* and the new blocks; downstream consumers (src/decision/client.js, src/decision/shadow.js, src/core/memory/*) already read these keys.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
Reason: single-model harness (devin/swe-2 only); override approved by human 2026-09-23 for cycle C52.
