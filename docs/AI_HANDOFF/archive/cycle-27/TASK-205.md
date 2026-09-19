# TASK-205 — Post-edit invalidation hooks (invalidation.js)

- Status: `done`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §6, §15
- Supersedes: `(none)`
- Superseded by: `(none)`
- Wave: `0`

## Goal

`notifyEdit`/`readDirty`/`drainDirty` over `.cache/index/dirty.json` — atomic writes, merge-safe updates, saturating at 5000 paths. The dirty set is how post-edit changes reach freshness (CI-204) and the compiler (CI-206).

## Target Files

- `src/core/codeintel/invalidation.js` — NEW per SPEC §6.
- `tests/core/invalidation.test.js` — NEW: tests below.

No other source files. Do NOT touch `freshness.js` (same-wave TASK-204) — the coupling is the `dirty.json` on-disk contract only.

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `notifyEdit(root, ['src/a.js'])` → `dirty.json` created `{paths:['src/a.js']}`, `readDirty` returns it | file persisted, sorted | tmp dir |
| 2 | unit | `drainDirty` returns accumulated paths then file cleared; second `readDirty` → `[]` | drained once | notifyEdit×2 then drain |
| 3 | edge (merge/concurrent) | sequential `notifyEdit` calls with overlapping paths → union dedupe, sorted; concurrent `Promise.all([notifyEdit,notifyEdit])` → no lost update (last-writer tmp+rename acceptable if documented, but no corrupt JSON) | valid union set | tmp dir, overlapping path lists |
| 4 | edge (corrupt/missing) | `dirty.json` containing garbage JSON → `readDirty`/`drainDirty` return `[]`, never throw | `[]` | pre-write invalid JSON file |
| 5 | edge (path hygiene) | `notifyEdit` with `'./x.js'` normalized to `'x.js'`; absolute paths and `../` escapes rejected/dropped | normalized, unsafe dropped | mixed input list |
| 6 | edge (saturation) | >5000 unique paths → `saturated:true` in file; `readDirty` still returns the stored set | saturated flag | generated path list (or lowered cap via internal const export) |

## Test Files

- `tests/core/invalidation.test.js`

## Verification Commands

```bash
yarn test tests/core/invalidation.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Writes atomic (tmp+rename via `fileOps.writeJson` or equivalent); a torn write never leaves corrupt JSON readable.
- [ ] Never throws on missing/corrupt file.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — self-contained. Shares `dirty.json` contract with TASK-204 (same wave, file-level only).

## Interfaces

- Consumes: `getIndexDir` (`src/index/paths.js`); `fileOps.writeJson`-style atomic write (`src/core/fileOps.js`).
- Produces:
  ```js
  getDirtyPath(projectRoot) → abs path
  notifyEdit(projectRoot, relPaths) → Promise<{ dirty: string[] }>
  readDirty(projectRoot) → Promise<string[]>          // non-destructive
  drainDirty(projectRoot) → Promise<string[]>          // returns then clears
  ```
  File contract: `.cache/index/dirty.json` = `{schemaVersion:1, paths:string[], saturated:boolean, updatedAt:string}`.
  Consumed by TASK-204 (freshness reads file directly), TASK-206 (`readDirty` in compiler), future index-refresh (`drainDirty`).

---

## Discussion

(chưa có comment)

## Executor Report

- EXECUTOR_TOOL: Claude Code
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution, worktree `.worktrees/task-205`, branch `handoff/task-205`)

### RED_OUTPUT (first run, before implementation)

```
FAIL  tests/core/invalidation.test.js [ tests/core/invalidation.test.js ]
Error: Failed to load url ../../src/core/codeintel/invalidation.js ... Does the file exist?
Test Files  1 failed (1)
     Tests  no tests
```

### GREEN_OUTPUT (final run)

```
✓ tests/core/invalidation.test.js (9 tests) 34ms
Test Files  1 passed (1)
     Tests  9 passed (9)
```

### Verification Commands run

```
/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/node_modules/.bin/vitest run tests/core/invalidation.test.js
→ 9/9 passed
vitest run tests/core/codeintel.test.js tests/core/contextPacket.test.js (adjacent regression)
→ 24/24 passed
```

### Files changed

- `src/core/codeintel/invalidation.js` (NEW) — `getDirtyPath`, `notifyEdit`, `readDirty`, `drainDirty`, `DIRTY_SCHEMA_VERSION`, `DIRTY_MAX_PATHS` (5000). Atomic tmp+rename via `fileOps.writeJson`; merge under `withFileLock` + read-merge-write retry (max 3) fallback; posix normalization, drops absolute/`..` paths; saturation flag; never throws on missing/corrupt.
- `tests/core/invalidation.test.js` (NEW) — all 6 required test cases (9 tests).

### Deviations

- Packet-cache invalidation omitted: confirmed `compiler.js` has no packet cache (per planner note); no no-op exported since task file allows omit.
- Concurrency hardening: used `withFileLock` (existing `fileOps`) around the merge so `Promise.all(notifyEdit,notifyEdit)` loses no updates; unlocked merge kept only as retry fallback.

## Reviewer Verdict

- REVIEWER_MODEL: claude (API reviewer agent — distinct model from EXECUTOR_MODEL claude-sonnet-4-6)
- Verdict: `approved`

### Findings

- Contract conforms to SPEC §6: `getDirtyPath`/`notifyEdit`/`readDirty`/`drainDirty` signatures exact; file shape `{schemaVersion:1, paths[], saturated, updatedAt}`; saturation cap 5000 via exported `DIRTY_MAX_PATHS`; sorted deduped union merges.
- Atomic writes via `fileOps.writeJson` (→ `writeFileAtomic`, tmp+rename verified in fileOps.js); merge hardened with `withFileLock` — concurrent `Promise.all` notifyEdit calls cannot lose updates; unlocked read-merge-write kept as fallback. On exhausted retries returns current state — never-throw contract honored at the boundary.
- Path hygiene verified in `normalizeDirtyPath`: strips `./`, rejects absolute (posix + `C:`), rejects `..` segments, posix-normalizes.
- Missing/corrupt file → `[]` never throws (`readJsonIfExists` + try/catch); `drainDirty` clears by writing empty set then returns drained paths.
- Nit (non-blocking): the retry loop runs an unlocked merge inside each locked-attempt failure, so attempts alternate lock→unlock rather than pure lock retries — convoluted but correct; `lastError` is captured then `void`-ed (kept for debugging only).

### Verification output (re-run fresh by reviewer)

```
$ yarn test tests/core/invalidation.test.js
✓ tests/core/invalidation.test.js (9 tests)
Tests 9 passed (9)
$ yarn test tests/core/codeintel.test.js tests/core/contextPacket.test.js   (adjacent regression)
✓ 25 passed
```
