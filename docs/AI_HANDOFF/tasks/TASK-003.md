# TASK-003 — `orchestration.allowUnsafeEval` knob + omp `eval` render gating

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003, FR-004, §10, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Add `orchestration.allowUnsafeEval` (single boolean knob, **default false**)
to the runtime config schema + template, and render omp's `tools.approval.eval`
from it — `allow` only on explicit opt-in, else `deny` (never `prompt`:
prompts dead-end under unattended). Migration paths never enable it. Policy
level only — no subprocess sandboxing.

## Target Files

- `src/core/runtimeConfig.js` — `orchestration.allowUnsafeEval` in
  `buildDefaultRuntimeConfig` (false) + `validateRuntimeConfig` boolean check
- `templates/.ukit/storage/config.template.json` — key `false` + description
  entry naming the eval-subprocess residual risk (audit §8)
- `src/render/buildVariables.js` — `omp.evalApproval` variable resolved from
  the project's runtime config (inject `loadRuntimeConfig` result via
  `runInstallPipeline` — keep render deterministic; missing/unreadable
  config → `deny`)
- `src/core/runInstallPipeline.js` — pass runtime config into
  `buildTemplateVariables` if not already reachable
- `templates/.omp/config.yml` — `eval: {{omp.evalApproval}}` + comment
  updated to name the knob (keep the residual-risk note)
- `tests/core/runtimeConfig.test.js` — extend (or new file)
- `tests/manifest/c38EvalGate.test.js` — new

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `default config has allowUnsafeEval false` | `buildDefaultRuntimeConfig().orchestration.allowUnsafeEval === false` | defaults |
| 2 | edge | `non-boolean rejected` | `"yes"` → validation error naming the key | config fixture |
| 3 | regression | `migration/install never sets it true` | merge/update paths leave absent-or-false | migration fixture |
| 4 | unit | `eval renders deny when knob absent/false` | rendered `eval: deny` | config fixture |
| 5 | unit | `eval renders allow when knob true` | rendered `eval: allow` | config fixture |
| 6 | edge | `unreadable config → deny (fail closed)` | missing .ukit config → `deny` | fixture |
| 7 | policy | `eval payloads (os.remove/shutil.rmtree/subprocess) not covered by text deny are why knob exists` | doc/policy assertion that eval `deny` is the fail-closed posture | — |

## Test Files

- `tests/core/runtimeConfig.test.js` (extend) or `tests/core/allowUnsafeEval.test.js` (new)
- `tests/manifest/c38EvalGate.test.js` (new)

## Verification Commands

```bash
yarn test tests/core/runtimeConfig.test.js tests/manifest/c38EvalGate.test.js
yarn test tests/core/ompConfigMerge.test.js tests/manifest/c35UnattendedMap.test.js tests/manifest/c34ApprovalMode.test.js
yarn test
```

## Acceptance Criteria

- [ ] Knob optional, boolean, default false; validation rejects non-boolean.
- [ ] Rendered omp `eval` follows the knob; unreadable config → `deny`.
- [ ] No `prompt` value anywhere on the eval path.
- [ ] All Test Cases PASS; full `yarn test` green at wave boundary.

## Dependencies

- TASK-002 (same template/merge neighborhood — sequential waves per advisor).

## Interfaces

- Consumes: TASK-002's merge `unresolvedTokens` report (new token must render
  clean — `{{omp.evalApproval}}` must be in the variables map or the C38
  token test fails).
- Produces: `orchestration.allowUnsafeEval` schema key consumed by
  TASK-005 compiler (`compilePermissionPolicy` input) and TASK-006 doctor
  (unsafe-eval-mismatch FAIL class); `omp.evalApproval` render variable.

---

## Discussion

### 2026-09-20 · planner · claude-sonnet-4-6
Design locked per SPEC §14: `deny` (not `ask`) when knob false — `ask` is
just `prompt` renamed on this surface and dead-ends unattended. The audit's
"recorded as dangerously autonomous, user-chosen" comment in the template
should be updated to name the knob instead of implying unconditional allow.

---

