# TASK-008 — permissionMode source of truth: config keys + runtime validation

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 D1-D2
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-001, FR-002, §5.1, §6
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Declare `orchestration.permissionMode: "unattended"` in the shipped config
template and repo-local runtime config, and teach `runtimeConfig.js` the
reserved-value enum + default so the product mode is a validated,
single-source-of-truth key.

## Target Files

- `templates/ukit/storage/config.json` — add `orchestration.permissionMode:
  "unattended"` (sibling after `advisorEnabled`, ~line 95) + matching
  `_help.orchestration.permissionMode` entry (Vietnamese convention)
- `.ukit/storage/config.json` — same key in the repo-local copy (gitignored;
  orchestrator copy-back applies if executor works in a worktree)
- `src/core/runtimeConfig.js` — `permissionMode: 'unattended'` in
  `buildDefaultRuntimeConfig` orchestration object;
  `const VALID_PERMISSION_MODES = new Set(['interactive','safe-auto','unattended'])`;
  `validateRuntimeConfig`: present → must be in set; absent → tolerated
- `tests/core/runtimeConfig.test.js` — extend with permissionMode cases

## Progress

<!-- executor appends milestone entries here per the fixed format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (regression) | template + repo config.json parse and `orchestration.permissionMode === 'unattended'` | RED now (key absent), GREEN after | both files |
| 2 | edge — enum boundary | `validateRuntimeConfig` rejects `permissionMode: 'yolo'` (and any non-reserved string) with a `permissionMode` error message | RED now | config object literal |
| 3 | edge — absent tolerated | `validateRuntimeConfig` passes a pre-C35 config with NO `permissionMode` key (absent ≠ invalid) | GREEN after impl | config object literal |
| 4 | unit | `buildDefaultRuntimeConfig()` output has `orchestration.permissionMode === 'unattended'` | RED now | function call |

## Test Files

- `tests/core/runtimeConfig.test.js` — all 4 cases.

## Verification Commands

```bash
yarn test tests/core/runtimeConfig.test.js
yarn test tests/core/runtimeConfigMergeSafety.test.js tests/core/runtimeConfigCompactDefault.test.js tests/core/runtimeConfigVersion.test.js tests/core/compactRuntimeParity.test.js
```

## Acceptance Criteria

- [ ] `orchestration.permissionMode: "unattended"` present in
  `templates/ukit/storage/config.json` AND `.ukit/storage/config.json`;
  `_help` entry written in the file's Vietnamese help style.
- [ ] `VALID_PERMISSION_MODES` = interactive | safe-auto | unattended;
  validation rejects non-members only when the key is present.
- [ ] All 4 test cases PASS fresh; existing runtimeConfig suites stay green.
- [ ] Reviewer verdict approved / approved_minor.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: config invariant consumed by TASK-009 (manifest test asserts the
  key), TASK-010 (migration reads the mode), TASK-011 (doctor check 1):
  `orchestration.permissionMode` ∈ `{interactive, safe-auto, unattended}`,
  shipped value `"unattended"`; `VALID_PERMISSION_MODES` export site:
  `src/core/runtimeConfig.js`.

---

## Discussion

### 2026-09-20 · planner · unic-smart

@executor — put `permissionMode` inside the `orchestration` object in BOTH
the JSON template and `buildDefaultRuntimeConfig`, same position (after
`advisorEnabled`) so template/default drift is visible at a glance. Do NOT
make it a `{{var}}` — static `"unattended"` per PLAN §3 D2. The `_help`
entry must follow the existing Vietnamese string convention; description
should name the three reserved values and note only `unattended` is
implemented this cycle.

---
