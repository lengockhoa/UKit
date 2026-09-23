# TASK-001 — Stage-key config plumbing (routing.rigor/fastPath/escalation)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, §6 Deployment and rollback
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Add the three v3 stage keys (`routing.rigor.stage`, `routing.fastPath.stage`,
`routing.escalation.stage`) to config defaults, the shipped config template, and
`validateRuntimeConfig` — all default `off`, absent/malformed resolves `off`.

## Target Files

- `src/core/runtimeConfig.js` — add the three keys to `buildDefaultRuntimeConfig()` under
  `routing` (beside `routeSchema`, ~line 260); extend the `routing.*` validation block
  (~line 535-549) to validate each new `<key>.stage` against the existing
  `VALID_ROUTE_STAGES` set using the same object-check + stage-check pattern.
- `templates/ukit/storage/config.json` — mirror the three keys into the `routing` block
  (~line 86-88), same shape as `routeSchema`.

## Progress
- 2026-09-23T14:27:20+0700 · milestone: stage-key plumbing green · last-green: vitest 73/73 (runtimeConfig + parity + compactDefault) · files: src/core/runtimeConfig.js, templates/ukit/storage/config.json, tests/core/runtimeConfig.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | defaults carry all three stage keys at `off` | `buildDefaultRuntimeConfig().routing.{rigor,fastPath,escalation}.stage === 'off'` | none |
| 2 | unit (happy) | validator accepts each stage value per key | `validateRuntimeConfig` returns no `routing.*` errors for `stage` ∈ off/shadow/canary/default on each key | config object literal |
| 3 | edge (malformed input) | invalid stage value rejected per key | `stage: 'loud'` on `routing.fastPath` → error naming `routing.fastPath.stage` | config object literal |
| 4 | edge (absent/legacy) | absent keys stay valid | config with only `routing.routeSchema` (pre-C47 shape) → no errors | config object literal |
| 5 | edge (type boundary) | non-object stage key rejected | `routing.rigor: 'off'` (string not object) → error naming `routing.rigor` | config object literal |

## Test Files

- `tests/core/runtimeConfig.test.js` — add cases 1–5 (match existing `routing.routeSchema` test style, ~line 916).
- `tests/consistency/runtimeConfigParity.test.js` — extend only if it enumerates `routing` keys explicitly; otherwise no change (verify by reading it first).

## Verification Commands

```bash
yarn vitest run tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/core/runtimeConfigCompactDefault.test.js
```

Lint/typecheck: N/A — no `lint`/`typecheck` script exists in `package.json`.

## Acceptance Criteria

- [ ] All 5 test cases PASS.
- [ ] `templates/ukit/storage/config.json` `routing` block carries the 3 new keys at `off`.
- [ ] Unknown siblings under `routing.*` remain valid (no regression to additive-namespace rule).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: config keys `routing.rigor.stage`, `routing.fastPath.stage`,
  `routing.escalation.stage` (values ∈ `off|shadow|canary|default`, default `off`) —
  consumed by TASK-002/003/004 via `resolveRouteStage(config, key)`.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
All three keys land in one task because `runtimeConfig.js` + `config.json` are single-file
surfaces — splitting would force artificial serialization. Stage *resolution* helpers are
NOT here; they ship with their first consumer (TASK-002 adds `resolveRouteStage`).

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
- EXECUTOR_SUBAGENT: omp:ExecT001-2
- RED_OUTPUT: |
    × routing.* stage keys (TASK-001 C47) > ships all three stage keys at "off" in the defaults
    × routing.* stage keys (TASK-001 C47) > rejects an invalid stage value naming the offending key
    × routing.* stage keys (TASK-001 C47) > rejects a non-object stage key naming the key itself
    Tests  4 failed | 59 passed (63)
    (4th failure = pre-existing TASK-008 permissionMode test: ENOENT on worktree-local
    .ukit/storage/config.json — gitignored file absent in fresh worktree; resolved by
    copying the repo-local config into the worktree, unrelated to this change.)

STATUS: DONE
SUMMARY: Added routing.rigor/fastPath/escalation stage keys (default `off`) to
  buildDefaultRuntimeConfig() and the shipped config template; extended the routing.*
  validation block to check all four stage keys against VALID_ROUTE_STAGES with the
  existing object-check + stage-check pattern (looped, identical error strings).
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 cases implemented verbatim.
FILES_CHANGED:
  - src/core/runtimeConfig.js: 3 new keys in routing defaults; validation loop over
    ['routeSchema','rigor','fastPath','escalation']
  - templates/ukit/storage/config.json: mirrored 3 keys at "off" in routing block
  - tests/core/runtimeConfig.test.js: new describe 'routing.* stage keys (TASK-001 C47)'
    with cases 1–5
TESTS_ADDED:
  - tests/core/runtimeConfig.test.js: ships all three stage keys at "off"; accepts every
    reserved stage value on each key; rejects invalid stage naming the key; stays valid
    for pre-C47 routeSchema-only config; rejects non-object stage key
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/core/runtimeConfigCompactDefault.test.js
  result: 73 pass / 0 fail (3 files)
  output_excerpt: |
    ✓ tests/consistency/runtimeConfigParity.test.js (3 tests) 5ms
    ✓ tests/core/runtimeConfigCompactDefault.test.js (7 tests) 5ms
    ✓ tests/core/runtimeConfig.test.js (63 tests) 73ms
    Test Files  3 passed (3)
         Tests  73 passed (73)
ISSUES: Worktree lacked gitignored .ukit/storage/config.json → 3 ENOENT failures on
  first green run (pre-existing env gap, also fails on clean tree); fixed by copying the
  repo-local config into the worktree. Parity test does not enumerate routing keys →
  no change needed there (verified by reading it).
HANDOFF_TO_REVIEWER: yes — STATUS DONE, reviewer phase per pipeline.
NEXT: ready for review
## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported)
VERIFICATION_RERUN:
  command: yarn vitest run tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/core/runtimeConfigCompactDefault.test.js
  result: 73 pass / 0 fail (3 files)
TEST_PLAN_COVERAGE: all-followed — cases 1-5 implemented verbatim with real assertions; RED_OUTPUT contains genuine failing-test output (4 failed incl. 1 unrelated env ENOENT, disclosed)
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved
NOTES: Executor model self-reported as devin/swe-2 — identical to reviewer model on this gateway; per run instructions flagged as executor-model-unverified rather than refused. Human, please confirm executor ran on a different model before merge. No lint/typecheck script exists in package.json — executor's N/A claim verified.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all model tiers to devin/swe-2 on this host — no opus/unic-smart lane exists; reviewer-tier contract unsatisfiable. Approved by the operator for cycle C47 (same authorization as the PLAN.md override).
