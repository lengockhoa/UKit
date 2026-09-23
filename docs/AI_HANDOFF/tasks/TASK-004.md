# TASK-004 — Config merge defaults←user←project

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (approach 4)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005, FR-006 (src half), §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`inspectRuntimeConfig`/`loadRuntimeConfig` merge the user-level config
(`~/.ukit/storage/config.json`) between built-in defaults and the project config:
`buildDefaultRuntimeConfig(mergeObjects(stripProjectManagedKeys(userRaw), projectRaw))`.
Project wins every key; user supplies personal defaults.

## Target Files

- `src/core/runtimeConfig.js` —
  - `inspectRuntimeConfig(projectRoot, { homeDir } = {})`: read
    `buildUserPaths({homeDir}).configPath`; on parse error set `user.parseError` and
    ignore the user layer (project config still applies — no total fallback).
  - `stripProjectManagedKeys(userRaw)`: remove `version` and `agent`; `console.warn`
    once per process per stripped key.
  - Return shape gains `user: { exists, parseError }`; `config` = merged result;
    `valid`/`errors` semantics for the project file unchanged.
  - New export `readMergedRuntimeConfig(projectRoot, { homeDir } = {})` → raw merged
    object (pre-validation) for consumers that only need key values (router).
  - `loadRuntimeConfig(projectRoot, { homeDir } = {})` — signature extended, behavior
    unchanged for absent user layer.
- `src/index/taskRouting.js` — `deriveTaskRoute`: replace the raw
  `readJsonFile('.ukit/storage/config.json')` fallback (line ~433) with
  `readMergedRuntimeConfig(absoluteRoot)` so the router sees user defaults.
- `tests/core/runtimeConfig.test.js` — extend with merge cases.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | user default applies | user config `{modelRoles:{judgment:'code'}}`, no project key → merged `modelRoles.judgment === 'code'` | tmp home + tmp project |
| 2 | edge (precedence) | project wins per key | user `judgment:'code'` + project `judgment:'smart'` → `'smart'`; user-only sibling keys survive | tmp home + tmp project |
| 3 | edge (malformed input) | malformed user config | `~/.ukit/storage/config.json` = `{bad json` → `user.parseError` set, project config still applied, no throw | tmp home + tmp project |
| 4 | edge (managed keys) | user version/agent stripped | user config `{version:'0.0.0', agent:'codex'}` → merged `version` = package version, `agent` = project/default value; warn emitted once | tmp home + tmp project |
| 5 | edge (missing layer) | no ~/.ukit | `user.exists === false`; config identical to today's project-only behavior | tmp project only |

## Test Files

- `tests/core/runtimeConfig.test.js` — extend.

## Verification Commands

```bash
yarn test tests/core/runtimeConfig.test.js tests/core/runtimeConfigMergeSafety.test.js tests/core/runtimeConfigVersion.test.js tests/core/runtimeConfigCompactDefault.test.js tests/consistency/runtimeConfigParity.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] `mergeObjects` semantics and `BLOCKED_MERGE_KEYS` unchanged.
- [ ] Invalid merged config still warns + falls back to defaults (existing behavior).
- [ ] No regression in runtimeConfig suites.

## Dependencies

- TASK-001 (`buildUserPaths`)

## Interfaces

- Consumes: `buildUserPaths({homeDir?}={})` (TASK-001); existing `mergeObjects`,
  `buildDefaultRuntimeConfig`, `validateRuntimeConfig`.
- Produces: `readMergedRuntimeConfig(projectRoot,{homeDir?}={}) → object` (consumed by
  TASK-007 router); `inspectRuntimeConfig` return gains `user:{exists,parseError}`
  (consumed by TASK-008 doctor).

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
`deriveTaskRoute` reads the raw project config file, not `loadRuntimeConfig` — the
`readMergedRuntimeConfig` helper exists precisely so the router gets the merged view
without pulling validation/warn semantics into the hot path. The mirror-side merged
read is TASK-007's job (route-task.mjs cannot import src/).

---
