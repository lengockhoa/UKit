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

- 2026-09-25T23:05:47+0700 · milestone: C79-11-guards · last-green: vitest routeTaskAtomicWrites 9/9, routeTaskLimits 10/10, indexCoreParity 22/22 · files: template_project/.claude/ukit/index/route-task.mjs, .claude/ukit/index/route-task.mjs, tests/index/routeTaskAtomicWrites.test.js · drift: test file declared under §Test Files; .claude/ twin is gitignored installed copy synced byte-identical

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Exec009-2
SUMMARY: Guarded all advisory writes in route-task.mjs main(): the touch:true hit-count read (~:1601) and BOTH persist/audit/cache-write clusters (cached-hit path ~:1654 and fresh-route path ~:1707) now degrade to `route-task: state persist degraded — <msg>` on stderr instead of propagating, and the top-level `await main()` became `main().catch(...)` emitting `route-task: <msg>` + exitCode 1. Installed twin .claude/ukit/index/route-task.mjs synced byte-identical.
TEST_PLAN_FOLLOWED: task §Test Cases — all 4 cases implemented; EACCES via chmod 0o500 on .claude/ukit + .ukit/storage/cache; injected main() failure via --import fixture poisoning crypto.createHash (hits stableMachineDigest inside main()).
FILES_CHANGED:
  - template_project/.claude/ukit/index/route-task.mjs: try/catch guards on 3 advisory-write sites + main().catch top-level guard
  - .claude/ukit/index/route-task.mjs: installed twin synced byte-identical (gitignored, copied after worktree edit)
  - tests/index/routeTaskAtomicWrites.test.js: new describe "C79-11" with 4 CLI-level tests (spawnSync)
TESTS_ADDED:
  - tests/index/routeTaskAtomicWrites.test.js: happy path writable caches; EACCES prints route + exit 0; touch failure reuses cached route; injected main() failure exits typed (stderr route-task: + exit 1)
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/index/routeTaskAtomicWrites.test.js tests/index/routeTaskLimits.test.js tests/index/indexCoreParity.test.js
  result: 41 pass / 0 fail (3 files)
  output_excerpt: |
    Test Files  3 passed (3)
         Tests  41 passed (41)
  red_evidence: |
    Pre-fix run: 3/4 new tests FAIL —
    EACCES case: unhandled rejection, no route printed;
    touch-failure case: crash before printRouteState;
    injected-failure case: raw unhandled-rejection stack (no `route-task:` prefix), thrown at stableMachineDigest <- buildRouteRequestKey <- main (route-task.mjs:6012 `await main()`).
    diff -q twins: IDENTICAL (installed twin synced post-edit)
ISSUES: none — cached-path persist pair (:1654) guarded in addition to spec'd :1695-1704 because it carries the identical EACCES/ENOSPC hazard and test-case 4 requires no-throw there; acceptance criterion "route output never lost" depends on it.
HANDOFF_TO_REVIEWER: yes — handoff reviewer is file-based; INDEX.md status flip owned by orchestrator per coop constraints
NEXT: ready for review
```

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (override: single-model host, PLAN-approved — model match not refused)
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/index/routeTaskAtomicWrites.test.js tests/index/routeTaskLimits.test.js tests/index/indexCoreParity.test.js
  result: 41 pass / 0 fail (3 files)
TEST_PLAN_COVERAGE: all-followed — 4/4 §Test Cases implemented as CLI-level spawnSync tests with real assertions; red_evidence records 3/4 pre-fix failures with concrete crash modes
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - template_project/.claude/ukit/index/route-task.mjs:1610 — touch-only failure logs "state persist degraded"; slightly misleading for a cache hit-count touch, but consistent family of diagnostics, non-blocking
    - tests/index/routeTaskAtomicWrites.test.js — chmod-based EACCES cases are POSIX-only; acceptable (suite is POSIX-scoped, repo targets unix installs)
NEXT_STATUS_FOR_INDEX: approved
NOTES: Twins verified byte-identical (diff -q IDENTICAL). Cached-path persist pair (~:1654) guarded beyond spec'd sites — justified: identical EACCES hazard and required by "route output never lost" criterion. Injected-failure test poisons crypto via NODE_OPTIONS --import; hits unconditional digest call inside main(), valid crash injection.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
