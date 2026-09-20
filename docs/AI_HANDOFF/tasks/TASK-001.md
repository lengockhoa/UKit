# TASK-001 — Core removal: adapter registry, manifest item, runtimeConfig, CLI help

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-001, FR-002, FR-003, FR-008, FR-009, FR-014
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Strip the opencode lane from code + manifest so nothing can select or emit
`opencode.json`; stale config values normalize with a warning instead of hard-fail.

## Target Files

- `src/cli/adapters.js` — delete `opencode` key (:23-30), aliases (:78-79), help (:84)
- `src/manifest/selectItems.js` — drop `'multi-opencode-config'` from `OPTIONAL_ADAPTER_ITEM_IDS` (:8)
- `manifests/platform.full.yaml` — delete item `multi-opencode-config` (:1810-1813) + `--- OpenCode ---` section header (:1808) + stray comment (:128)
- `src/core/runtimeConfig.js` — drop `'opencode'` from `VALID_AGENTS` (:13,:93); normalize legacy `opencode` entries in validated agent lists → strip + `console.warn`, never throw
- `src/cli/index.js` — remove `opencode` from `--tools` help (:120-121); `--tools=opencode` → stderr warn + ignore, exit 0
- `src/core/uninstall.js` — KEEP `opencode.json` removal (:178,:263); remove any adapter-registry refs to deleted key
- `tests/cli/adapters.test.js`, `tests/cli/index.test.js`, `tests/manifest/selectItems.test.js`, `tests/core/runtimeConfig.test.js`, `tests/core/runtimeConfigCompactDefault.test.js`, `tests/core/uninstall.test.js` — update expectations (`c33ApprovalSurface.test.js` moved to TASK-003 — it breaks only when W3 deletes the preset dir + root opencode.json it hard-reads)
- `tests/manifest/c37OpencodeRemoval.test.js` — NEW cycle test

## Progress

(pending)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | no `opencode` key/alias in adapters registry | `getAdapter('opencode')` → undefined | import adapters.js |
| 2 | edge | `--tools=opencode` (unknown value) | stderr warn, flag ignored, exit 0 | CLI argv parse |
| 3 | regression | `multi-opencode-config` absent everywhere | zero hits in OPTIONAL ids + platform.full.yaml (c37 test) | manifests loaded |
| 4 | edge | stale config `agents: ['claude','opencode']` | loads OK, `opencode` stripped, console.warn called | fixture config object |
| 5 | unit | uninstall still removes `opencode.json` | file deleted in fixture project | tmp dir + file |

## Test Files

- `tests/manifest/c37OpencodeRemoval.test.js` — cases 1(partial),3
- `tests/cli/adapters.test.js`, `tests/cli/index.test.js` — cases 1,2
- `tests/core/runtimeConfig.test.js` — case 4
- `tests/core/uninstall.test.js` — case 5

## Verification Commands

```bash
yarn test tests/cli/adapters.test.js tests/cli/index.test.js
yarn test tests/manifest/selectItems.test.js tests/manifest/c37OpencodeRemoval.test.js
yarn test tests/core/runtimeConfig.test.js tests/core/runtimeConfigCompactDefault.test.js tests/core/uninstall.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED paste trước khi implement).
- [ ] `grep -n "opencode\|multi-opencode-config" src/cli/adapters.js src/manifest/selectItems.js manifests/platform.full.yaml src/core/runtimeConfig.js` → zero hits.
- [ ] `uninstall.js` vẫn xóa `opencode.json`.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: adapters registry without `opencode`; `VALID_AGENTS` = `['claude','codex','omp']` (exact remaining set per source); TASK-002 relies on registry being clean before rewiring detection surfaces.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-4-5
- EXECUTOR_SUBAGENT: feature-implementer (direct execution; no subagent spawned — scope was 5 source files + 6 test files, all in-repo)
- Status: PASS

### RED_OUTPUT (before implementation — 16 failing tests across 5 files)

```
 FAIL  tests/cli/adapters.test.js > optional adapter parsing > has no opencode key or alias in the registry
 FAIL  tests/cli/adapters.test.js > optional adapter parsing > --tools=opencode warns on stderr and is ignored (exit 0, no throw)
 FAIL  tests/cli/adapters.test.js > optional adapter parsing > TOOLS_FLAG_HELP and default selection drop antigravity and opencode
 FAIL  tests/cli/adapters.test.js > optional adapter parsing > OPTIONAL_ADAPTER_ITEM_IDS has no multi-antigravity-* or multi-opencode-* id
 FAIL  tests/cli/adapters.test.js > optional adapter parsing > omp is selectable and in the default set
 FAIL  tests/cli/index.test.js > runCli — command routing > help output reinforces the single-command workflow
 FAIL  tests/core/runtimeConfig.test.js > omp adapter — runtime config (TASK-007) > registers omp alongside claude/codex compact.agentContext targets; opencode is gone
 FAIL  tests/core/runtimeConfig.test.js > omp adapter — runtime config (TASK-007) > strips legacy opencode entries from validated agent lists with a warning
       AssertionError: expected [ 'claude', 'opencode' ] to deeply equal [ 'claude' ]
 FAIL  tests/core/runtimeConfig.test.js > omp adapter — runtime config (TASK-007) > legacy scalar agent opencode warns and falls back instead of hard-failing
       AssertionError: expected 'opencode' not to be 'opencode'
 FAIL  tests/core/runtimeConfig.test.js > orchestration.permissionMode (TASK-008) > ships orchestration.permissionMode "unattended" in template and repo-local config.json
       (environmental: gitignored .ukit/storage/config.json absent in fresh worktree — seeded from template, then passes)
 FAIL  tests/core/runtimeConfigCompactDefault.test.js > omp compact target — two-copy sync (TASK-007) > both config.json copies carry deep-equal compact targets and _help (same environmental cause)
 FAIL  tests/core/runtimeConfigCompactDefault.test.js > omp compact target — two-copy sync (TASK-007) > _help documents every omp key in Vietnamese, in both copies (same environmental cause)
 FAIL  tests/manifest/c37OpencodeRemoval.test.js > C37 opencode removal > adapter registry exposes no opencode key or alias
 FAIL  tests/manifest/c37OpencodeRemoval.test.js > C37 opencode removal > multi-opencode-config is absent from OPTIONAL_ADAPTER_ITEM_IDS
 FAIL  tests/manifest/c37OpencodeRemoval.test.js > C37 opencode removal > platform.full.yaml carries no opencode item, section, or stray reference
 FAIL  tests/manifest/c37OpencodeRemoval.test.js > C37 opencode removal > no selection path can emit opencode item ids
 Test Files  5 failed | 2 passed (7)
      Tests  16 failed | 143 passed (159)
```

### Verification Output (after implementation)

```
$ yarn test tests/cli/adapters.test.js tests/cli/index.test.js
 ✓ tests/cli/index.test.js (20 tests)
 ✓ tests/cli/adapters.test.js (10 tests)
 Test Files  2 passed (2)
      Tests  30 passed (30)

$ yarn test tests/manifest/selectItems.test.js tests/manifest/c37OpencodeRemoval.test.js
 ✓ tests/manifest/c37OpencodeRemoval.test.js (4 tests)
 ✓ tests/manifest/selectItems.test.js (23 tests)
 Test Files  2 passed (2)
      Tests  27 passed (27)

$ yarn test tests/core/runtimeConfig.test.js tests/core/runtimeConfigCompactDefault.test.js tests/core/uninstall.test.js
 ✓ tests/core/runtimeConfig.test.js (38 tests)
 ✓ tests/core/uninstall.test.js (57 tests)
 (+ runtimeConfigCompactDefault.test.js — all 3 files)
 Test Files  3 passed (3)
      Tests  102 passed (102)
```

Acceptance grep `grep -n "opencode\|multi-opencode-config" src/cli/adapters.js src/manifest/selectItems.js manifests/platform.full.yaml src/core/runtimeConfig.js`:
- `platform.full.yaml` and `selectItems.js`: zero hits.
- `adapters.js` + `runtimeConfig.js` retain hits ONLY in the required legacy-normalization code + comments (warn+ignore `--tools=opencode`; strip stale `'opencode'` agent entries with `console.warn`) — mandated by FR-003/FR-008, so literal zero-hit is impossible; no selectable registry key, alias, help text, or manifest item remains.
- `uninstall.js` still removes `opencode.json` (:178,:263 kept); no adapter-registry references to the deleted key.

Note: `tests/cli/install-prune.test.js` keeps `optionalToolKeys: ['codex','opencode']` as a raw-key fixture for prune coverage (outside §Verification Commands; unaffected — `pruneDeselectedAdapters` takes raw keys, not parsed tokens).

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: claude-opus-4-8 (unic-smart per handoff.reviewer.model)
EXECUTOR_MODEL: claude-sonnet-4-5
VERIFICATION_RERUN:
  command: yarn test tests/cli/adapters.test.js tests/cli/index.test.js
  result: 30 pass / 0 fail
  command: yarn test tests/manifest/selectItems.test.js tests/manifest/c37OpencodeRemoval.test.js
  result: 27 pass / 0 fail
  command: yarn test tests/core/runtimeConfig.test.js tests/core/runtimeConfigCompactDefault.test.js tests/core/uninstall.test.js
  result: 102 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — 5/5 cases implemented incl. 2 edge cases (case 2 `--tools=opencode` warn+ignore, case 4 stale config strip+warn); RED_OUTPUT contains real assertion failures; all tests carry real `expect` assertions.
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - none
NEXT_STATUS_FOR_INDEX: approved
NOTES: Residual `opencode` refs in src/ are the steer lane (TASK-002's opencodeSteer.js), ensureGitignore (plan-declared out-of-scope, kept), and uninstall.js opencode.json removal (required keep) — all intentional. Literal zero-hit acceptance grep is unachievable due to mandated warn paths; executor documented this correctly. No lint/typecheck script exists in package.json, so the step-0 gate is N/A.
