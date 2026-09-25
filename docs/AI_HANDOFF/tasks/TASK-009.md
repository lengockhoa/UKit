# TASK-009 — route-task: guard unguarded cache/state writes + top-level catch (C79-11)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-011
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Shipped `route-task.mjs` crashes on advisory-side effects: the hit-count `touch`, `persistSharedRouteState`, `appendRouteAuditEntry`, `writeRecentCacheEntry` run unguarded (EACCES/ENOSPC under lock → unhandled rejection), and the top-level `await main()` has no `.catch` — a routing helper must never die over a cache write, and a real crash must exit typed, not as an unhandled rejection.

## Target Files

- `template_project/.claude/ukit/index/route-task.mjs` + `.claude/ukit/index/route-task.mjs` — BOTH twins, identical edits: (a) `:1601-1606` guard `readRecentCacheEntry(..., {touch:true})` → failure skips touch; (b) `:1695-1704` guard persist/audit/cache write trio → `console.error('route-task: state persist degraded — <msg>')` + `printRouteState` still runs; (c) `:6011-6013` `await main()` → `main().catch(err => { console.error('route-task: <msg>'); process.exitCode = 1; })`. Twins byte-identical today — keep them so.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | normal route run with writable caches | route state printed; cache/state persisted | tmp root, valid index |
| 2 | regression | cache/state dir unwritable (EACCES) | route state STILL printed to stdout; stderr degrade warning; process exits 0 | chmod 0o500 on cache dir |
| 3 | regression | injected main() failure | stderr `route-task: <msg>` + exitCode 1 (no unhandled rejection crash) | corrupt input forcing throw / stub |
| 4 | edge (touch failure only) | readRecentCacheEntry touch rejects | cached route reused, printed, no throw | cache readable but write fails |

## Test Files

- `tests/index/routeTaskAtomicWrites.test.js` — all cases (file exists; add the EACCES/rejection cases there).

## Verification Commands

```bash
yarn vitest run tests/index/routeTaskAtomicWrites.test.js tests/index/routeTaskLimits.test.js tests/index/indexCoreParity.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Route output never lost to an advisory-cache failure.
- [ ] Top-level crash → `route-task:` stderr + exitCode 1.
- [ ] Mirror twins byte-identical after edit.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: existing helpers `readRecentCacheEntry`, `persistSharedRouteState`, `appendRouteAuditEntry`, `writeRecentCacheEntry`, `printRouteState` (all already imported/defined in the file).
- Produces: stdout route-state contract unchanged; stderr may now carry `route-task:` degrade diagnostics; exit code 1 on fatal (was unhandled rejection).

---

## Discussion

(chưa có comment)
