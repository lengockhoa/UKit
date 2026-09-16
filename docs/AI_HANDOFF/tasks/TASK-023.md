# TASK-023 — Make refresh `--changed` incremental

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H14

## Goal
Use validated changed-file hints to avoid a full rebuild when the existing index schema/fingerprint supports a safe incremental update.

## Target Files
- `.claude/ukit/index/refresh-index.mjs` — validate and pass changed paths.
- `src/index/buildIndex.js`, runtime mirror — incremental merge/delete API.
- `tests/index/indexIncrementalRefresh.test.js` — changed/add/delete/unsafe fallback tests.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | one changed source | parse only that source; merge artifacts atomically |
| edge | deleted source | remove symbols/files and refresh fingerprint |
| security | absolute/`..` path | reject hint and perform safe full discovery |
| edge | stale schema/config | full rebuild, never incremental corruption |
| happy | unchanged hinted file | no artifact rewrite |

## Test Files
- `tests/index/indexIncrementalRefresh.test.js`
- `tests/index/indexing.test.js`

## Verification Commands
```bash
yarn vitest run tests/index/indexIncrementalRefresh.test.js tests/index/indexing.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] `--changed` changes work performed, not only console output.
- [ ] Hints are project-relative, normalized, deduplicated, and contained.
- [ ] Incremental artifacts are equivalent to a clean full rebuild.

## Dependencies
- TASK-020, TASK-021, TASK-022

## Interfaces
- Consumes: `buildCodeIndex({rootDir, changedFiles, discoverySnapshot})`.
- Produces: `{mode:'incremental'|'full', parsedFiles, removedFiles}`.

## Discussion
Correctness wins: any ambiguity falls back to the bounded full path introduced by TASK-021.
