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

- 2026-09-25T22:31+07:00 · milestone: green — locked-RMW + touch guard land on src + twins · last-green: vitest run tests/liveness/tokenUtilsLockSpin.test.js tests/core/tokenPipeline.test.js → 14/14 pass (4 new tests RED first: twin+src lost-update, twin EACCES touch, stale-lock assert) · files: src/core/token/index.js, template_project/.claude/ukit/runtime/token-utils.mjs, .claude/ukit/runtime/token-utils.mjs, tests/core/tokenPipeline.test.js, tests/liveness/tokenUtilsLockSpin.test.js · drift: .claude/ukit/runtime/token-utils.mjs is a declared target file; it is gitignored so it lives untracked in main repo — copied byte-identical from worktree twin (cmp verified)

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

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:feature-implementer (Exec003-3)
- STATUS: DONE

### What changed

- `src/core/token/index.js`: touch path (`readPromptCacheEntry`), `writePromptCacheEntry`, and `deletePromptCacheEntries` now run their read-merge-write inside `withFileLock(promptCachePath)` from `fileOps.js`. The locked section RE-READS the document so merges apply to freshest state (lost entries/hitCounts closed). Touch: lock-busy or entry-gone-under-lock degrades to the in-memory `touchedEntry` (never rejects, never writes unlocked). Write: lock-busy returns freshest doc; the write is skipped+journaled, never unlocked. Delete: lock-busy → `{removed:0}`, consistent with the never-throw contract.
- `template_project/.claude/ukit/runtime/token-utils.mjs` AND `.claude/ukit/runtime/token-utils.mjs` (byte-identical, `cmp` verified): (a) touch-path write wrapped in try/catch → returns `touchedEntry` on writeJson failure — the FR-009 guard the twins never received (the twin imported `withFileLock` but never used it); (b) same locked-RMW via the module's own `withFileLock`. Write busy→`null` (same as invalid-entry path). Root `.claude` twin is gitignored/untracked — copied from the worktree twin after edit; drift noted in Progress.

### RED output (before fix)

```
FAIL tests/core/tokenPipeline.test.js > two concurrent writePromptCacheEntry calls converge — both entries survive
AssertionError: expected [ 'rmw:writer-a' ] to deeply equal [ 'rmw:writer-a', 'rmw:writer-b' ]
FAIL tests/liveness/tokenUtilsLockSpin.test.js > two concurrent writePromptCacheEntry calls converge — both entries survive
AssertionError: expected [ 'rmw:writer-a' ] to deeply equal [ 'rmw:writer-a', 'rmw:writer-b' ]
FAIL tests/liveness/tokenUtilsLockSpin.test.js > reclaims a .lock dir owned by a dead process past staleMs, then writes
AssertionError: expected true to be false  (pre-seeded lock dir never touched — no lock use)
FAIL tests/liveness/tokenUtilsLockSpin.test.js > touch:true still resolves the bumped entry when the cache dir is unwritable
Error: EACCES: permission denied, open '.../prompt-cache.json.tmp-...'  (twin touch path threw — missing FR-009 guard)
Test Files  2 failed (2) — 4 failed | 10 passed (14)
```

### Verification Output

```
command: ../../node_modules/.bin/vitest run tests/liveness/tokenUtilsLockSpin.test.js tests/core/tokenPipeline.test.js   (worktree cwd; == §Verification Commands)
 ✓ tests/core/tokenPipeline.test.js (8 tests) 189ms
 ✓ tests/liveness/tokenUtilsLockSpin.test.js (6 tests) 713ms
 Test Files  2 passed (2) | Tests  14 passed (14) | Duration 885ms
command: cmp ../../.claude/ukit/runtime/token-utils.mjs template_project/.claude/ukit/runtime/token-utils.mjs → no output; twins byte-identical
related-suites: fileOpsLockSpin, stateFileLocks, withFileLock → pass. contextHardcapGate + recordExecutionModule "live mirror missing" failures are environmental: .claude/ mirrors are gitignored and don't exist inside worktrees — pre-existing, unrelated to this diff.
```

### Test placement note

§Test Cases table mapped cases 1/2/5 to `tests/core/tokenPipeline.test.js` and 3/4 to `tests/liveness/tokenUtilsLockSpin.test.js`. Implemented: cases 1/2/5 already existed for src in tokenPipeline (extended with case 3 there); the TWIN copies of cases 2/3/4/5 went into `tokenUtilsLockSpin.test.js` — the file the task says already exercises the twin's lock machinery — so both copies of every case are covered.

### Files changed

- `src/core/token/index.js` — locked RMW on all three cache mutators
- `template_project/.claude/ukit/runtime/token-utils.mjs` — touch guard + locked RMW
- `.claude/ukit/runtime/token-utils.mjs` — byte-identical copy of the twin (untracked/gitignored)
- `tests/core/tokenPipeline.test.js` — src concurrency test (case 3)
- `tests/liveness/tokenUtilsLockSpin.test.js` — twin cases 2/3/4/5

### Milestone commit

- `9b10064b` on `handoff/task-003` (inside worktree only; nothing pushed)

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (omp:feature-implementer Exec003-3 — same-model host, per PLAN.md human-approved override: no refusal on model match)
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/liveness/tokenUtilsLockSpin.test.js tests/core/tokenPipeline.test.js
  result: 14 pass / 0 fail (main repo, vitest 2.1.9)
TEST_PLAN_COVERAGE: all-followed — case1/2/5 exist for src in tokenPipeline.test.js, twin copies + cases 3/4 in tokenUtilsLockSpin.test.js; case 3 duplicated for src at tokenPipeline.test.js:164; placement deviation (twin cases in lockSpin file) documented, coverage complete. RED_OUTPUT is real assertion failures.
FINDINGS:
  critical: none
  important: none
  minor: none
NOTES: Re-read-under-lock + fail-closed busy semantics match withFileLock contract (verified vs async-lock.mjs:426). Locked re-read prevents resurrecting concurrently-deleted entries (lockedIndex<0 path). Twins cmp-verified byte-identical post-edit (untracked root twin included). EACCES is non-transient so the touch catch degrades immediately — no latency regression on read-only caches.
NEXT_STATUS_FOR_INDEX: approved

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
