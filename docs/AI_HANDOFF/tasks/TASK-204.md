# TASK-204 — Incremental overlay + per-branch snapshot (freshness.js)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5, §12, §15
- Supersedes: `(none)`
- Superseded by: `(none)`
- Wave: `0`

## Goal

Incremental overlay hashing (stat only dirty/diffed paths, reuse stored `overlayEntries`) and per-branch snapshot isolation (`freshness-<branch>.json`) in `freshness.js`, preserving the C26 non-git live-stat invariant.

## Target Files

- `src/core/codeintel/freshness.js` — MODIFIED: add `getBranchKey`, extend `getSnapshotPath`/`readSnapshot`/`writeSnapshot`/`computeIdentity`/`computeOverlayHash` per SPEC §5. All existing exported signatures stay backward-compatible (opts params additive).
- `tests/core/freshnessIncremental.test.js` — NEW: tests below.

**Do NOT import `invalidation.js`** (same-wave task). Read `.cache/index/dirty.json` directly per the on-disk contract in SPEC §6 (`{paths:[], saturated}`). Do NOT touch `runtimeConfig.js` — read `codeIntel.freshness.incremental` defensively (default true).

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | incremental == full: `computeIdentity(root,{incremental:true})` on clean tree with prior snapshot == `computeIdentity(root,{incremental:false})` | identical identity hex | tmp git repo, index dir with files.json + stored snapshot |
| 2 | unit | per-branch isolation: snapshot written on `main`, branch key `feature-x` → `readSnapshot` sees fresh file `freshness-feature-x.json`, main file untouched | two distinct snapshot paths | git repo with two branch names (mock `git branch --show-current` via spawn or write both keys) |
| 3 | edge (non-git invariant) | non-git dir, no `dirty.json` → overlay still stats every manifest path; editing a file post-snapshot → `stale:true` | stale detected without dirty set | tmp dir, no `.git`, files.json fixture |
| 4 | edge (detached HEAD) | detached HEAD → snapshot path `freshness-detached-<head8>.json`; `getBranchKey` returns `detached-<8hex>` | correct filename | git repo `git checkout <sha>` |
| 5 | edge (dirty-set gate) | non-git + `dirty.json` lists edited path → incremental pass re-stats only dirty path; result still detects `stale:true` | identity changes, reuse of unchanged entries | dirty.json fixture per SPEC §6 shape |
| 6 | unit | legacy read-compat: only `freshness.json` exists (C26 shape, no `overlayEntries`) → `readSnapshot` reads it, `guardLevel` works (may trigger full pass, never throws) | snapshot resolved | legacy freshness.json fixture |

## Test Files

- `tests/core/freshnessIncremental.test.js`
- Regression: `tests/core/freshness.test.js` must stay green (existing behavior on default paths).

## Verification Commands

```bash
yarn test tests/core/freshnessIncremental.test.js tests/core/freshness.test.js
yarn test tests/core/codeintel.test.js tests/cli/indexTools.test.js   # consumers of guardLevel/snapshot
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Non-git identity **never** trusts stored `files.json` mtimes — live `fs.stat` only (SPEC §12).
- [ ] Existing exports unchanged in signature; C26 `freshness.test.js` green untouched.
- [ ] Git spawns keep 3s timeout, never throw.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- Shares `dirty.json` on-disk contract with TASK-205 (same wave) — read the file, do not import the module.

## Interfaces

- Consumes: `getIndexDir`, `getArtifactPath`, `INDEX_SCHEMA_VERSION` (`src/index/paths.js`); `loadRuntimeConfig` (`src/core/runtimeConfig.js`); `dirty.json` file contract `{schemaVersion, paths[], saturated, updatedAt}` (SPEC §6).
- Produces:
  ```js
  getBranchKey(rootDir) → string
  getSnapshotPath(rootDir, { branch }?) → abs path
  computeIdentity(rootDir, { incremental? } = {}) → { identity, headSha, overlayHash, configHash }
  ```
  Snapshot object gains `branch` + `overlayEntries`. Consumed by TASK-206 (compiler staleness path) and `ukit index status|doctor` (unchanged callers).

---

## Discussion

(chưa có comment)

## Executor Report

(pending)

## Reviewer Verdict

(pending)
