# TASK-003 — token: port touch-write guard to shipped twins + lock cache RMW (C79-04/19)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004, FR-019
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Two prompt-cache fixes across all three copies: (a) the shipped `token-utils.mjs` twins never received C78 FR-009's touch-write try/catch — a cache-hit touch on a read-only/full cache crashes hooks; (b) the read-merge-write in `readPromptCacheEntry`/`writePromptCacheEntry`/`deletePromptCacheEntries` is unlocked — concurrent hooks lose entries/hitCounts.

## Target Files

- `src/core/token/index.js:239-306` — run prompt-cache read-merge-write (`readPromptCacheEntry` touch path, `writePromptCacheEntry`, `deletePromptCacheEntries`) under `withFileLock` on the cache file (touch path: lock-busy → skip write, return entry; write paths: serialize, never write unlocked).
- `template_project/.claude/ukit/runtime/token-utils.mjs` + `.claude/ukit/runtime/token-utils.mjs` — BOTH twins, identical edits: (a) `:479-493` wrap touch-path `writeJson` in try/catch → return `touchedEntry` on failure (mirror `src/core/token/index.js:273-283`); (b) same locked-RMW semantics via the module's embedded lock helper. Twins are byte-identical today — keep them so.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | touch a readable+writable cache entry | entry returned, hitCount persisted | tmp projectRoot, seeded cache |
| 2 | regression | touch-path writeJson rejects (EACCES) | `touchedEntry` returned, no throw (mirror + src) | mock writeJson/fs to reject |
| 3 | regression | two concurrent writePromptCacheEntry calls | final document contains BOTH entries | parallel writer promises on one cache file |
| 4 | edge (lock expiry) | lock held by dead/foreign owner past staleMs | stale lock reclaimed, write succeeds (or degraded per module contract — document which) | pre-seeded `.lock` dir w/ stale mtime |
| 5 | edge (empty) | touch on entryIndex<0 | `null` returned, no write attempted | empty cache doc |

## Test Files

- `tests/liveness/tokenUtilsLockSpin.test.js` — cases 3, 4 (file exists; it already exercises the twin's lock machinery).
- `tests/core/tokenPipeline.test.js` — cases 1, 2, 5 (file exists).

## Verification Commands

```bash
yarn vitest run tests/liveness/tokenUtilsLockSpin.test.js tests/core/tokenPipeline.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Mirror twins byte-identical to each other after edit (cmp check).
- [ ] Touch path never rejects on cache-write failure (all 3 copies).
- [ ] Cache RMW serialized — concurrent writers converge, no lost entries.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `withFileLock` contract from the module's own lock twin (`async-lock.mjs`/`withFileLock` — verify which the file already uses); `readPromptCacheEntry(projectRoot, requestKey, {maxEntries, touch})` signature unchanged.
- Produces: identical return shapes; only failure mode removed (no rejection on touch-write failure).

---

## Discussion

(chưa có comment)
