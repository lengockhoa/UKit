# TASK-007 — Router + route-task.mjs mirror integration

- Status: `ready`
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

---
