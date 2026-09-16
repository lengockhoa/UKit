# TASK-020 — Reuse index discovery snapshot

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H09

## Goal
Eliminate stale-check → rebuild double enumeration by returning the discovered snapshot/fingerprint and passing it into `buildCodeIndex`.

## Target Files
- `src/index/buildIndex.js` — expose discovery result and optional build snapshot.
- `.claude/ukit/index/lib/index-core.mjs` — mirror change.
- `.claude/ukit/index/refresh-index.mjs` — pass snapshot.
- `tests/index/indexing.test.js` — Git invocation-count regression.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | changed source refresh | two Git calls total for refresh, not four |
| edge | snapshot root/schema mismatch | reject snapshot and rediscover once |
| edge | file disappears after snapshot | skip safely during parse |
| happy | fresh index | one discovery then skip |

## Test Files
- `tests/index/indexing.test.js`
- `tests/index/indexCoreParity.test.js`

## Verification Commands
```bash
yarn vitest run tests/index/indexing.test.js tests/index/indexCoreParity.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] One discovery per refresh attempt.
- [ ] Snapshot is immutable/versioned and rooted to absolute project path.
- [ ] Source/runtime mirror parity passes.

## Dependencies
- none

## Interfaces
- Consumes: `inspectIndexStaleness(options) -> {stale,snapshot}`.
- Produces: `buildCodeIndex({rootDir, discoverySnapshot})`.

## Discussion
Keep `isIndexStale()` compatibility as a boolean wrapper for existing callers.
