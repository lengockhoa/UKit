# TASK-007 — Router + route-task.mjs mirror integration

- Status: `pending_review`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (approaches 4+6)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-006, FR-010, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

The router emits user/project playbook bodies in place of built-in workflow policies,
and both the in-process router and the shipped standalone mirror read the merged
(user+project) runtime config.

## Target Files

- `src/index/taskRouting.js` — when `workflowPolicyName` is set, call
  `resolvePlaybook(workflowPolicyName, { projectRoot: absoluteRoot })`; if a
  user/project playbook supplies a body, `routeSummary.workflowPolicy` carries it and
  `routeSummary.workflowPolicySource ∈ {'builtin','user','project'}` is set (emit the
  key only when a policy is emitted — stage-off route shape must not change).
  `deriveTaskRoute` already reads merged config via TASK-004's
  `readMergedRuntimeConfig` — verify no remaining raw config read in this file.
- `templates/.claude/ukit/index/route-task.mjs` — self-contained twin (no src/
  imports):
  - `readMergedConfig(rootDir)`: read `<rootDir>/.ukit/storage/config.json` +
    `path.join(os.homedir(), '.ukit', 'storage', 'config.json')`; deep-merge
    user ← project (plain-object recursion, arrays/scalars replaced, block
    `__proto__`/`constructor`/`prototype`); strip `version`/`agent` from the user
    object. Replace the four raw `readJson(... '.ukit/storage/config.json')` sites
    (~lines 588, 862, 1113, 1247).
  - Playbook lookup: on lanes with a workflow policy, try
    `<root>/.ukit/playbooks/<name>.md` then `~/.ukit/playbooks/<name>.md`; first hit
    wins (project > user); body = file minus frontmatter; empty body → fall through.
    Emit resolved body + `workflowPolicySource` matching src behavior.
  - Parity-locked tables (`const contracts`, `const policyByMode`) byte-identical.

## Progress

- 2026-09-23T12:35:00+07:00 · milestone: task-007 router+mirror user-layer awareness · last-green: vitest 144/144 (taskRouting + routeTaskUserLayer + resolvedRouteContract + executionContractSync) · files: src/index/taskRouting.js, templates/.claude/ukit/index/route-task.mjs, tests/index/taskRouting.test.js, tests/index/routeTaskUserLayer.test.js, tests/index/resolvedRouteContract.test.js · drift: tests/index/resolvedRouteContract.test.js — stage-off key-set test switched to an informational prompt (its old prompt routes to find-cause, a policy lane that now legitimately emits workflowPolicySource)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | user playbook emitted | `~/.ukit/playbooks/bug-fix.md` exists → `find-cause` route `workflowPolicy` = user body, `workflowPolicySource === 'user'` | tmp project + tmp home |
| 2 | edge (precedence) | project beats user | both dirs have `bug-fix.md` → project body, `source === 'project'`; neither → builtin, `source === 'builtin'` | tmp project + tmp home |
| 3 | edge (missing data) | no playbook files | `workflowPolicy` = builtin text; `workflowPolicySource === 'builtin'`; stage-off summary keys unchanged | tmp project, empty home |
| 4 | edge (malformed input) | malformed user config in mirror | `readMergedConfig` with `{bad json` user file → project config returned, no throw | tmp home + tmp project |
| 5 | regression | parity + contract shape | `executionContractSync.test.js` + `resolvedRouteContract.test.js` stay green | repo suite |

## Test Files

- `tests/index/taskRouting.test.js` — extend.
- `tests/index/routeTaskUserLayer.test.js` — (new) mirror merged-config + playbook
  lookup (import the .mjs module like `routeTaskAtomicWrites.test.js` does).

## Verification Commands

```bash
yarn test tests/index/taskRouting.test.js tests/index/routeTaskUserLayer.test.js tests/index/resolvedRouteContract.test.js tests/consistency/executionContractSync.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] `contracts`/`policyByMode` literals in route-task.mjs unchanged.
- [ ] `workflowPolicySource` absent when no policy is emitted.
- [ ] No regression in router/consistency suites.

## Dependencies

- TASK-004 (`readMergedRuntimeConfig`), TASK-006 (`resolvePlaybook`)

## Interfaces

- Consumes: `readMergedRuntimeConfig(projectRoot,{homeDir?}={})` (TASK-004);
  `resolvePlaybook(policyName,{projectRoot,homeDir,builtins?}={})` (TASK-006).
- Produces: `routeSummary.workflowPolicySource ∈ {'builtin','user','project'}`
  (additive, only when a policy is emitted); mirror `readMergedConfig(rootDir)`
  internal helper.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
This task deliberately owns BOTH `taskRouting.js` and `route-task.mjs` — they are the
same change on two surfaces; splitting them would chain two waves over one behavior.
The mirror's merge/frontmatter helpers are small self-contained copies (documented
mirror pattern, same as `contracts`). Keep them minimal — ~40 lines total.

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:ExecT007
SUMMARY: deriveTaskRoute resolves the lane's workflow policy through resolvePlaybook (project > user > builtin) and stamps routeSummary.workflowPolicySource; route-task.mjs mirror gains self-contained readMergedConfig (user ← project deep-merge, version/agent stripped, proto keys blocked) at all four raw config-read sites plus resolveWorkflowPolicy with identical precedence; hot-cache fingerprint now stats both config layers.
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 covered (4 new tests in taskRouting.test.js, 6 in new routeTaskUserLayer.test.js, regression via the two contract suites)
FILES_CHANGED:
  - src/index/taskRouting.js: deriveTaskRoute gains homeDir (forwarded to readMergedRuntimeConfig + resolvePlaybook); buildRouteSummary gains resolvedWorkflowPolicy param, emits workflowPolicySource only when a policy is emitted
  - templates/.claude/ukit/index/route-task.mjs: +os import; +mergeConfigObjects/stripProjectManagedKeys/readMergedConfig/readPlaybookBody/isSafePlaybookName/resolveWorkflowPolicy; 4 raw config reads → readMergedConfig; fingerprint stats both layers; finalizeTaskRoute resolves policy; compactRouteSummary carries workflowPolicySource
  - tests/index/taskRouting.test.js: +describe 'deriveTaskRoute — user-level playbook layer' (4 tests)
  - tests/index/routeTaskUserLayer.test.js: new — mirror playbook precedence + merged config (6 tests)
  - tests/index/resolvedRouteContract.test.js: stage-off key-set test uses informational prompt (old prompt legitimately emits workflowPolicySource on the find-cause lane)
TESTS_ADDED:
  - tests/index/taskRouting.test.js: user playbook emitted; project beats user; builtin fallback; no-policy lane omits workflowPolicySource
  - tests/index/routeTaskUserLayer.test.js: user playbook emitted; project beats user; builtin fallback; user config supplies routeSchema.stage; project wins per key; malformed user config falls back without throwing
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/index/taskRouting.test.js tests/index/routeTaskUserLayer.test.js tests/index/resolvedRouteContract.test.js tests/consistency/executionContractSync.test.js
  result: 144 pass / 0 fail
  output_excerpt: |
    ✓ tests/index/routeTaskUserLayer.test.js (6 tests) 333ms
    Test Files  4 passed (4)
    Tests  144 passed (144)
RED_OUTPUT: |
  tests/index/routeTaskUserLayer.test.js — 4 failed pre-implementation:
    expected 'You own this bug. Reproduce, root-cau…' to be 'USER BUG FIX PLAYBOOK'
    expected 'You own this bug. Reproduce, root-cau…' to be 'PROJECT BUG FIX PLAYBOOK'
    expected undefined to be 1 (routeVersion — user config ignored)
  tests/index/taskRouting.test.js — 3 failed pre-implementation:
    expected builtin text to be 'USER BUG FIX PLAYBOOK' / 'PROJECT BUG FIX PLAYBOOK'
    expected undefined to be 'builtin' (workflowPolicySource)
ISSUES: none — contracts/policyByMode literals byte-identical (parity suite green); workflowPolicySource absent on no-policy lanes (frozen key set intact)
HANDOFF_TO_REVIEWER: yes — handoff mode, STATUS DONE
NEXT: ready for review
```

---

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported; same-model gateway — unverified, see NOTES)
VERIFICATION_RERUN:
  command: ./node_modules/.bin/vitest run tests/index/taskRouting.test.js tests/index/routeTaskUserLayer.test.js tests/index/resolvedRouteContract.test.js tests/consistency/executionContractSync.test.js
  result: 144 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — 5/5 cases (user playbook, project>user precedence, builtin fallback + stage-off key set, malformed user config, parity/contract regression); RED_OUTPUT contains real assertion failures
FINDINGS:
  critical: none
  important: none
  minor:
    - file: templates/.claude/ukit/index/route-task.mjs:4616 — readMergedConfig returns {} (not null) when both layers are missing; matches src readMergedRuntimeConfig contract and all call sites use optional chaining — noted for parity awareness only
NEXT_STATUS_FOR_INDEX: approved
NOTES: Executor and reviewer both report devin/swe-2 — model isolation cannot be verified on this gateway; human please confirm before merge. Mirror helpers (mergeConfigObjects/readPlaybookBody/resolveWorkflowPolicy) verified line-by-line against src/core/runtimeConfig.js + src/core/userPlaybooks.js: identical precedence, frontmatter rules, safe-name check, and blocked-key set. contracts/policyByMode literals untouched (parity suite green); workflowPolicySource correctly gated on emitted policy.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all model tiers to devin/swe-2 on this host — no opus/unic-smart lane exists, so the reviewer-tier contract is unsatisfiable. Approved by the operator for cycle C46 (same authorization as the PLAN.md override).
