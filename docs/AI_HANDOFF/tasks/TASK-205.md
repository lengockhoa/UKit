# TASK-205 — Post-edit invalidation hooks (invalidation.js)

- Status: `ready`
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

(pending)

## Reviewer Verdict

(pending)
