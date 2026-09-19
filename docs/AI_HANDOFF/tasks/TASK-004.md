# TASK-004 — Freshness identity layer (freshness.js)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Implement snapshot identity (`HEAD sha + overlay hash + config hash`), `.cache/index/freshness.json` read/write, and the `guardLevel` L0 query-time guard with L1–L4 recommendation ladder (SPEC §7).

## Target Files

- `src/core/codeintel/freshness.js` — NEW: `computeIdentity/readSnapshot/writeSnapshot/guardLevel` per SPEC §7. Snapshot path = `getIndexDir(root)/freshness.json` (reuse `src/index/paths.js` — do NOT touch `runtimePaths.js`, owned by TASK-002).
- `tests/core/freshness.test.js` — NEW: tests below.

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `computeIdentity` in git repo → `{identity, headSha(40hex), overlayHash, configHash}`; identical second call same identity | deterministic sha1 | tmp git repo (`git init` + 1 commit) |
| 2 | edge | non-git dir → `headSha:'nogit'`, still returns identity; no throw after 3s timeout path | `headSha==='nogit'` | tmp dir without `.git` |
| 3 | edge | dirty file changes overlayHash → `guardLevel` reports `stale:true` + `recommendedLevel` L1/L2 | stale detected | snapshot written, then file modified |
| 4 | edge | missing `freshness.json` → `readSnapshot` null, `guardLevel` recommends ≥L1 | `snapshot:null`, `stale:true` | index dir absent |
| 5 | unit | `guardLevel` with `maxLevel:'L0'` never recommends >L0 even when stale | `recommendedLevel:'L0'` | stale snapshot + maxLevel L0 |

## Test Files

- `tests/core/freshness.test.js`

## Verification Commands

```bash
yarn test tests/core/freshness.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Git spawns have 3s timeout and never throw (SPEC §7).
- [ ] configHash covers `{codeIntel,memoryV2,compact.enabled}` + `INDEX_SCHEMA_VERSION`.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — self-contained; reads `getIndexDir`, `INDEX_SCHEMA_VERSION` from `src/index/paths.js`, `loadRuntimeConfig`.

## Interfaces

- Consumes: `getIndexDir`, `INDEX_SCHEMA_VERSION` (`src/index/paths.js`); `loadRuntimeConfig` (`src/core/runtimeConfig.js`).
- Produces: `computeIdentity`, `readSnapshot`, `writeSnapshot`, `guardLevel` (SPEC §7). Used by TASK-010 (packet `freshness` block) and TASK-011 (`ukit index status|doctor`).

---

## Discussion

(chưa có comment)

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-6
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT:
```
Error: Failed to load url ../../src/core/codeintel/freshness.js (resolved id: ../../src/core/codeintel/freshness.js) in .../tests/core/freshness.test.js. Does the file exist?
Test Files  1 failed (1) — Tests no tests
```
(module did not exist before implementation — confirmed RED)
Verification Output:
```
$ yarn test tests/core/freshness.test.js
 ✓ tests/core/freshness.test.js (6 tests) 255ms
 Test Files  1 passed (1)
      Tests  6 passed (6)
Done in 0.72s.
```
Status: PASS
Note: `guardLevel` default `maxLevel` is 'L4' (uncapped recommendation); callers like `ukit index doctor` pass their own cap — passing `{maxLevel:'L0'}` correctly clamps to L0 per test case 5. node_modules was symlinked from the main repo to run yarn inside the worktree.
