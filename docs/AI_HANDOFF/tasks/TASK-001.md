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
