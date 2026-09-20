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

- 2026-09-20T20:52:00+07:00 · milestone: allowUnsafeEval knob + omp eval render gating · last-green: tests/core/runtimeConfig.test.js (41) + tests/manifest/c38EvalGate.test.js (5) + ompConfigMerge/c35UnattendedMap/c34ApprovalMode/ompContextLayer/c33ApprovalSurface all pass; live .omp/config.yml rendered `eval: "deny"` · files: src/core/runtimeConfig.js, src/render/buildVariables.js, src/core/runInstallPipeline.js, templates/.omp/config.yml, templates/ukit/storage/config.json, tests/core/runtimeConfig.test.js, tests/manifest/c38EvalGate.test.js, tests/manifest/c33ApprovalSurface.test.js, tests/manifest/c34ApprovalMode.test.js, tests/manifest/c35UnattendedMap.test.js, tests/consistency/ompContextLayer.test.js · drift: c33/c34/c35/ompContextLayer test edits — pre-existing assertions on the literal `eval: allow` row had to accept the new `{{omp.evalApproval}}` render token (template-only); semantics now asserted via c38EvalGate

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


## Executor Report

STATUS: DONE
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-6
EXECUTOR_SUBAGENT: Claude:feature-implementer
SUMMARY: Added `orchestration.allowUnsafeEval` (optional boolean, default false, non-boolean rejected) to runtimeConfig schema + shipped template config (with residual-risk description), rendered omp `tools.approval.eval` via the `{{omp.evalApproval}}` variable — `allow` only on explicit `=== true`, else `deny` (fail-closed on missing/unreadable/corrupt config; never `prompt`/`ask`); `runInstallPipeline` now injects `loadRuntimeConfig(projectRoot)` into `buildTemplateVariables`. Verified end-to-end: `node bin/ukit install` in the worktree rendered live `.omp/config.yml` `eval: "deny"`.
TEST_PLAN_FOLLOWED: task §Test Cases — all 7 cases implemented (1–3 in tests/core/runtimeConfig.test.js; 4–7 in tests/manifest/c38EvalGate.test.js)
FILES_CHANGED:
  - src/core/runtimeConfig.js: `allowUnsafeEval: false` in buildDefaultRuntimeConfig + optional boolean validation in validateRuntimeConfig
  - src/render/buildVariables.js: new `runtimeConfig` param + `omp.evalApproval` variable (`allow` iff `orchestration.allowUnsafeEval === true`, else `deny`)
  - src/core/runInstallPipeline.js: `await loadRuntimeConfig(projectRoot)` passed into buildTemplateVariables (invalid config degrades to defaults → deny)
  - templates/.omp/config.yml: `eval: "{{omp.evalApproval}}"` + comment names the knob and the eval-subprocess residual risk
  - templates/ukit/storage/config.json: `"allowUnsafeEval": false` + description entry naming the eval-subprocess residual risk
  - tests/core/runtimeConfig.test.js: +3 tests (default false; non-boolean rejected; migration never enables / opt-in survives)
  - tests/manifest/c33ApprovalSurface.test.js, tests/manifest/c34ApprovalMode.test.js, tests/manifest/c35UnattendedMap.test.js, tests/consistency/ompContextLayer.test.js: template eval row now accepts the `{{omp.evalApproval}}` token (rendered values still constrained to allow|deny)
TESTS_ADDED:
  - tests/manifest/c38EvalGate.test.js: token declared on template eval row; deny when absent/false; allow only on true; fail-closed on corrupt/missing (never prompt/ask); policy assertion (eval bypasses bash.patterns → deny is fail-closed posture)
RED_OUTPUT: |
  FAIL tests/core/runtimeConfig.test.js — "defaults orchestration.allowUnsafeEval to false": expected undefined to be false (received: undefined); "rejects a non-boolean": no validation error; "never auto-enables": expected undefined to be false
  FAIL tests/manifest/c38EvalGate.test.js — "eval for config null: expected 'allow' to be 'deny'" (template shipped literal `eval: allow`; token/comment assertions failed: `{{omp.evalApproval}}`/`allowUnsafeEval` not found)
  Test Files 2 failed (2) | Tests 8 failed | 38 passed (46)
VERIFICATION:
  command: yarn test tests/core/runtimeConfig.test.js tests/manifest/c38EvalGate.test.js
  result: 46 pass / 0 fail
  command: yarn test tests/core/ompConfigMerge.test.js tests/manifest/c35UnattendedMap.test.js tests/manifest/c34ApprovalMode.test.js
  result: 26 pass / 0 fail
  command: yarn test (full suite)
  result: 2894 pass / 10 fail — all 10 in doc-consistency lanes (configDocsSync Release-Policy mirror, instructionRender/contextDocsParity CLAUDE.md+AGENTS.md drift, docRegistry, liveStateDocs WORKLOG_ARCHIVE) and reproduced identically on the untouched base repo — pre-existing worktree/live-state artifact (gitignored live files wiped/rendered by `ukit install` seeding), not caused by this change
  output_excerpt: |
    ✓ tests/core/runtimeConfig.test.js (41 tests)
    ✓ tests/manifest/c38EvalGate.test.js (5 tests)
    ✓ tests/core/ompConfigMerge.test.js (14 tests)
    ✓ tests/manifest/c35UnattendedMap.test.js (5 tests)
    ✓ tests/manifest/c34ApprovalMode.test.js (7 tests)
    .omp/config.yml (live, rendered by real install): `eval: "deny"` — fail-closed confirmed
ISSUES: 10 pre-existing doc-consistency failures on the base repo (gitignored CLAUDE.md/AGENTS.md Release-Policy mirror + WORKLOG_ARCHIVE.md live-state); unrelated to this diff — flagged for the wave-boundary/cycle owner. Also updated 4 pre-existing tests that asserted the literal `eval: allow` template row (drift noted in Progress).
HANDOFF_TO_REVIEWER: yes — handoff reviewer pipeline; set task to pending_review in INDEX.md
NEXT: ready for review
