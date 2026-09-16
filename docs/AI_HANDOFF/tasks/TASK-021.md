# TASK-021 — Bound discovery and contain symlinks

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H10,H11,H12,H15

## Goal
Apply one top-level discovery deadline, divide the Git budget, and prevent fallback traversal from following real paths outside the project root.

## Target Files
- `src/index/buildIndex.js` — deadline/AbortSignal and root-containment check.
- `.claude/ukit/index/lib/index-core.mjs` — mirror.
- `tests/index/indexDiscoveryLiveness.test.js` — fake Git/symlink regressions.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | Git hangs twice | total discovery respects one ceiling, not 2×15 s |
| regression | directory symlink leaves root | external file is not indexed |
| happy | normal Git repository | tracked/untracked discovery output remains equivalent |
| edge | symlink cycle inside root | terminates and indexes each real directory once |
| edge | deadline during fallback | classified timeout; no partial artifact commit |

## Test Files
- `tests/index/indexDiscoveryLiveness.test.js`
- `tests/index/indexCoreParity.test.js`

## Verification Commands
```bash
yarn vitest run tests/index/indexDiscoveryLiveness.test.js tests/index/indexCoreParity.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] Discovery has one documented wall-clock deadline.
- [ ] `realpath` must equal root or begin with `root + path.sep`.
- [ ] Timeout cannot replace valid prior index artifacts.

## Dependencies
- TASK-020

## Interfaces
- Consumes: `discoverProjectFiles(root,{signal,deadlineMs})`.
- Produces: snapshot or typed `IndexDiscoveryTimeoutError`.

## Discussion
Fallback may index symlinked files only when their real path remains inside root; document this explicitly.
