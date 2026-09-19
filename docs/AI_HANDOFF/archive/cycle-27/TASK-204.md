# TASK-204 — Incremental overlay + per-branch snapshot (freshness.js)

- Status: `done`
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

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution)

### TDD cycle

- RED_OUTPUT (first run, 6 failed / 4 passed — missing `getBranchKey`, per-branch paths, `overlayEntries`):
  ```
  × non-git live-stat invariant > no dirty.json → full live stat … expected false to be true
  × legacy read-compat > … expected true to be false
  Test Files 1 failed | Tests 6 failed | 4 passed (10)
  ```
- GREEN + verification (fresh runs):
  ```
  ✓ tests/core/freshness.test.js (6 tests)
  ✓ tests/core/freshnessIncremental.test.js (10 tests)
  Tests 16 passed (16)
  ✓ tests/cli/indexTools.test.js (15 tests)
  ✓ tests/core/codeintel.test.js (20 tests)
  Tests 35 passed (35)
  ```

### Files changed

- `src/core/codeintel/freshness.js` — MODIFIED additively: `getBranchKey` (sanitized branch | `detached-<head8>` | `nogit`); `getSnapshotPath(rootDir,{branch})` → `freshness-<key>.json`; `readSnapshot` resolves branch file then legacy `freshness.json`; `writeSnapshot` writes branch file + legacy `freshness.json` alias; `computeIdentity(rootDir,{incremental})` gains `branch` + `overlayEntries`; `computeOverlayHash` accepts additive `{incremental, snapshot}` opts, still returns hex string. Non-git incremental reuses stored `overlayEntries` only when `dirty.json` exists and is not saturated; all changed/dirty/added paths still use **live `fs.stat`** — stored `files.json` mtimes never read (C26 invariant). Git mode unions porcelain ∪ `dirty.json` paths.

### Deviations / notes

- Pre-existing bug found: `getArtifactPath(rootDir,'files')` returned `.cache/index/files` (no extension) — the non-git manifest path was dead code. Fixed via `INDEX_ARTIFACTS.files` mapping; non-git overlay now actually reads `files.json` as intended.
- Excluded `.cache/` paths from overlay (git + dirty union): writing `freshness*.json`/`dirty.json` must not self-invalidate the overlay.
- `writeSnapshot` writes the legacy `freshness.json` alias in addition to the branch file (required to keep C26 `freshness.test.js` green, which reads `freshness.json` directly).

## Reviewer Verdict

- REVIEWER_MODEL: claude (API reviewer agent — distinct model from EXECUTOR_MODEL claude-sonnet-4-6)
- Verdict: `approved`

### Findings

- Non-git invariant preserved and verified: incremental reuse of `snapshot.overlayEntries` only when `incremental===true` AND dirty tracking active (dirty.json exists, not saturated) AND a stored entry exists — all changed/dirty/added paths stat live via `fs.stat`; `files.json` `mtimeMs` never read (SPEC §12, C26 R4.5).
- Per-branch isolation correct: `getBranchKey` → sanitized branch | `detached-<head8>` | `nogit`; `getSnapshotPath` → `freshness-<key>.json`; `readSnapshot` resolves branch file then legacy `freshness.json` (C26 read-compat → forces one full pass, never throws); `writeSnapshot` dual-writes branch file + legacy alias (keeps C26 `freshness.test.js` green — verified).
- Pre-existing bug fix confirmed real: C26 `overlayHashManifest` read `getArtifactPath(rootDir,'files')` = `.cache/index/files` (no extension — dead code path); now uses `INDEX_ARTIFACTS.files` = `files.json`. Correct fix within task scope.
- `.cache/` exclusion from overlay union prevents dirty/snapshot writes self-invalidating the overlay — sound.
- Git mode: porcelain is the diff (dirty.json unioned defensively); stored overlayEntries intentionally not reused (git already proves the change set). Spawn timeout 3s preserved, `runGit` never throws. `computeIdentity`/`computeOverlayHash` signatures additive (`{incremental, snapshot}` opts); `indexTools.js` callers unchanged-compatible.
- Nit (non-blocking): `getSnapshotPath(rootDir,{branch})` does not sanitize an explicitly passed `branch` (e.g. `'feat/x'` would nest `freshness-feat/x.json`); all internal callers pass the sanitized `getBranchKey` value.

### Verification output (re-run fresh by reviewer)

```
$ yarn test tests/core/freshnessIncremental.test.js tests/core/freshness.test.js tests/core/codeintel.test.js tests/cli/indexTools.test.js
✓ freshnessIncremental (10) ✓ freshness (6) ✓ codeintel (20) ✓ indexTools (15)
Tests 51 passed (51)
```
