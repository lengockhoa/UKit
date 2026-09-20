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

- 2026-09-20 · executor · tests RED (3 fail) → impl (runtimeConfig + template + repo-local config) → GREEN 36/36 + 23/23 related suites · commit 0e4b904c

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

## Executor Report

- EXECUTOR_TOOL: Claude Code
- EXECUTOR_MODEL: claude-sonnet-4-5-20250929
- EXECUTOR_SUBAGENT: none (direct execution)
- Status: PASS

### RED_OUTPUT (first run, before implementation)

```
× orchestration.permissionMode (TASK-008) > ships orchestration.permissionMode "unattended" in template and repo-local config.json
× orchestration.permissionMode (TASK-008) > rejects a non-reserved permissionMode when the key is present
× orchestration.permissionMode (TASK-008) > buildDefaultRuntimeConfig ships orchestration.permissionMode "unattended"

FAIL tests/core/runtimeConfig.test.js > orchestration.permissionMode (TASK-008) > rejects a non-reserved permissionMode when the key is present
AssertionError: expected true to be false // validation.valid — no permissionMode validation existed

FAIL tests/core/runtimeConfig.test.js > orchestration.permissionMode (TASK-008) > buildDefaultRuntimeConfig ships orchestration.permissionMode "unattended"
AssertionError: expected undefined to be 'unattended' // Object.is equality

Test Files  1 failed (1)
     Tests  3 failed | 33 passed (36)
```

(Case 3 — absent tolerated — passed trivially before impl, as specified "GREEN after impl".)

### Verification Output

`yarn test tests/core/runtimeConfig.test.js`:

```
 ✓ tests/core/runtimeConfig.test.js (36 tests) 32ms
 Test Files  1 passed (1)
      Tests  36 passed (36)
```

`yarn test tests/core/runtimeConfigMergeSafety.test.js tests/core/runtimeConfigCompactDefault.test.js tests/core/runtimeConfigVersion.test.js tests/core/compactRuntimeParity.test.js`:

```
 ✓ tests/core/runtimeConfigMergeSafety.test.js (6 tests)
 ✓ tests/core/runtimeConfigCompactDefault.test.js (7 tests)
 ✓ tests/core/compactRuntimeParity.test.js (5 tests)
 ✓ tests/core/runtimeConfigVersion.test.js (5 tests)
 Test Files  4 passed (4)
      Tests  23 passed (23)
```

### Note

`.ukit/storage/config.json` is gitignored: I created a worktree-local copy of the
live repo file with `orchestration.permissionMode: "unattended"` (after
`advisorEnabled`) + `_help.orchestration.permissionMode` (Vietnamese, names the
three reserved values, notes only `unattended` is implemented this cycle) so
test case 1 verifies GREEN in-worktree. ORCHESTRATOR: apply the same two edits
to the live `/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.ukit/storage/config.json`
on copy-back — the gitignore means git will not carry this file.

`VALID_PERMISSION_MODES` is exported from `src/core/runtimeConfig.js`
(export site for TASK-009/010/011 consumers). `permissionMode` sits after
`advisorEnabled` in both the JSON template and `buildDefaultRuntimeConfig`,
static `"unattended"` (not a `{{var}}`). Validation is optional-present:
absent → tolerated; present → must be in {interactive, safe-auto, unattended}.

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

## Reviewer Verdict

- VERDICT: changes_requested (REFUSED — model isolation violated)
- REVIEWER_MODEL: claude-sonnet-4-5 (session alias "sonnet" per .claude/settings.json + ~/.claude/settings.json; resolves to same model as executor — exact snapshot unverifiable from env)
- EXECUTOR_MODEL: claude-sonnet-4-5-20250929
- VERIFICATION_RERUN: PASS — `yarn test tests/core/runtimeConfig.test.js` 36/36 green; 4 related suites 23/23 green; live `.ukit/storage/config.json` confirmed to carry `orchestration.permissionMode: "unattended"` + `_help` entry
- FINDINGS:
  - critical: reviewer = executor model — this session runs the same Sonnet model the executor reported; handoff config requires reviewer ≠ executor (default unic-smart / claude-opus-5). Independent re-review by a different model is required before this task can be approved.
  - minor (advisory for re-review): implementation itself looks correct — `VALID_PERMISSION_MODES` exported with the 3 reserved values; optional-present validation (absent tolerated, present must be in set); key placed after `advisorEnabled` in template, `buildDefaultRuntimeConfig`, and live repo config; `_help` entry follows Vietnamese convention; all 4 required test cases + 1 extra boundary test present and green. Note: test case 1 depends on gitignored `.ukit/storage/config.json` existing — per spec for the dev repo.
- NEXT_STATUS_FOR_INDEX: changes_requested — implementation evidence green, but approval requires re-review by a non-Sonnet reviewer model

## Reviewer Verdict (round 2)

- VERDICT: approved
- REVIEWER_MODEL: swe-2-medium (main-session model; recorded per assistant entries in live session transcript ~/.claude/projects/-Volumes-KHOA-EXTENAL-WORKING-PROJECT-WORKING-UKit/2106a6b7-e22f-48b2-a270-5831d7a4d079.jsonl)
- EXECUTOR_MODEL: claude-sonnet-4-5-20250929
- VERIFICATION_RERUN: PASS — independent rerun this turn: `yarn test tests/core/runtimeConfig.test.js` 36/36 green; `yarn test tests/core/runtimeConfigMergeSafety.test.js tests/core/runtimeConfigCompactDefault.test.js tests/core/runtimeConfigVersion.test.js tests/core/compactRuntimeParity.test.js` 23/23 green
- FINDINGS:
  - Isolation: reviewer model swe-2-medium ≠ executor claude-sonnet-4-5-20250929 — round-1 refusal condition resolved.
  - FR-001 conformance: `orchestration.permissionMode: "unattended"` present after `advisorEnabled` in `templates/ukit/storage/config.json` AND live `.ukit/storage/config.json`; `_help.orchestration.permissionMode` follows Vietnamese convention, names the three reserved values, notes only `unattended` is implemented this cycle.
  - FR-002 conformance: `VALID_PERMISSION_MODES = Set(['interactive','safe-auto','unattended'])` exported from `src/core/runtimeConfig.js` (export site for TASK-009/010/011 consumers); `buildDefaultRuntimeConfig` ships `permissionMode: 'unattended'`; `validateRuntimeConfig` is optional-present (`!== undefined` → absent tolerated, present must be in set — `null`/non-string correctly rejected as present-invalid).
  - Diff hygiene: additive only, no unrelated changes; all 4 required test cases + 1 bonus boundary test (all reserved values accepted) present and green; template/default ordering aligned so drift is visible per planner note.
  - advisory (non-blocking): test case 1 reads gitignored `.ukit/storage/config.json`, so GREEN depends on the dev-repo copy existing — inherent to spec; executor's copy-back note correctly flagged the orchestrator step and the live file is confirmed updated.
- NEXT_STATUS_FOR_INDEX: approved

## Reviewer Verdict (tier-qualified)

- VERDICT: approved
- REVIEWER_MODEL: unic-smart (code-reviewer agent tier; harness backend: moonshotai/kimi-for-coding)
- EXECUTOR_MODEL: claude-sonnet-4-5
- VERIFICATION_RERUN: PASS — re-ran this turn: `yarn test tests/core/runtimeConfig.test.js` 36/36 green; diff `18fe8602..HEAD` spot-checked and matches spec
- FINDINGS:
  - Isolation: executor claude-sonnet-4-5 ≠ reviewer backend kimi-for-coding — prior refusal condition resolved; round-2 verdict recorded `swe-2-medium` which model-guard rejects, this round records the required tier-qualified label.
  - FR-001/FR-002 conformance confirmed: `VALID_PERMISSION_MODES` exported with the 3 reserved values; `buildDefaultRuntimeConfig` ships `permissionMode: 'unattended'` after `advisorEnabled`; optional-present validation (absent tolerated, present must be in set); template carries key + Vietnamese `_help` entry.
  - All 4 required test cases + 1 bonus boundary test present and green; additive-only diff, no unrelated changes.
- NEXT_STATUS_FOR_INDEX: approved
