# TASK-006 — token: guard readPromptCacheEntry touch write

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-009
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`readPromptCacheEntry(touch:true)` performs an unguarded cache rewrite in a read API; wrap the touch-write so a full/unwritable cache can't reject the read.

## Target Files

- `src/core/token/index.js` — touch branch (:278-284): try/catch around normalize+`writePromptCacheDocument` → on failure `return touchedEntry`.

## Progress

- 2026-09-25T18:46:00 · milestone: green + verification · last-green: `vitest tests/core/tokenPipeline.test.js tests/liveness/tokenUtilsLockSpin.test.js tests/manifest/c38RenderedTokens.test.js` — 11/11 pass · files: src/core/token/index.js, tests/core/tokenPipeline.test.js, docs/AI_HANDOFF/tasks/TASK-006.md · drift: task file updated in-worktree (progress/report only)


## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | cache hit, touch:true, writable | returns entry with hitCount+1; file updated | tmp project root, seeded cache |
| 2 | edge (unwritable) | touch:true, write rejects | resolves with touchedEntry (in-memory bumped), no throw | mock writePromptCacheDocument / read-only dir |
| 3 | edge (missing) | no cache entry | returns null/undefined per existing contract — unchanged | empty cache file |
| 4 | regression | read path never rejects on write failure | promise resolves | fixture from #2 |

## Test Files

- `tests/core/tokenPipeline.test.js` — add cases above (file exists).

## Verification Commands

```bash
yarn vitest run tests/core/tokenPipeline.test.js tests/liveness/tokenUtilsLockSpin.test.js tests/manifest/c38RenderedTokens.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `readPromptCacheEntry(projectRoot, key, {touch})` — never rejects on touch-write failure; returns in-memory `touchedEntry` as fallback.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: Exec006 (feature-implementer)
- Status: `done` — PASS

### RED_OUTPUT (before fix — expected failures)

```
 FAIL  tests/core/tokenPipeline.test.js > token pipeline > touch:true still resolves the bumped entry when the cache dir is unwritable
Caused by: Error: EACCES: permission denied, open '.../ukit-token-pipeline-.../.ukit/storage/cache/prompt-cache.json.tmp-...'
 ❯ writeFileAtomic src/core/fileOps.js:120:7
 ❯ Module.writeJson src/core/fileOps.js:201:3
 ❯ writePromptCacheDocument src/core/token/index.js:232:3
 ❯ Module.readPromptCacheEntry src/core/token/index.js:274:3

 FAIL  tests/core/tokenPipeline.test.js > token pipeline > touch:true read never rejects on a failed cache rewrite
AssertionError: promise rejected "Error: EACCES: permission denied, open ..." instead of resolving

 Test Files  1 failed (1)
      Tests  2 failed | 5 passed (7)
```

### Implementation

`src/core/token/index.js` `readPromptCacheEntry` touch branch: wrapped `normalizePromptCacheDocument` + `writePromptCacheDocument` in try/catch — on any write failure it now `return touchedEntry` (in-memory bumped entry) instead of rejecting the read. No other code path touched; `writePromptCacheEntry`/`deletePromptCacheEntries` semantics unchanged.

### Verification Output (after fix — fresh run this turn)

Command: `../../node_modules/.bin/vitest run tests/core/tokenPipeline.test.js tests/liveness/tokenUtilsLockSpin.test.js tests/manifest/c38RenderedTokens.test.js`
(worktree has no node_modules; vitest binary resolved from parent repo install — imports resolve through the worktree's own src/)

```
 ✓ tests/core/tokenPipeline.test.js (7 tests) 17ms
 ✓ tests/manifest/c38RenderedTokens.test.js (2 tests) 47ms
 ✓ tests/liveness/tokenUtilsLockSpin.test.js (2 tests) 516ms

 Test Files  3 passed (3)
      Tests  11 passed (11)
```

### Tests Added (tests/core/tokenPipeline.test.js)

- `touch:true still resolves the bumped entry when the cache dir is unwritable` — case #2: chmod 0o500 cache dir → resolves touchedEntry with hitCount=1, no throw.
- `touch:true read never rejects on a failed cache rewrite` — case #4: `.resolves.toMatchObject({requestKey, hitCount:1})` under unwritable dir.
- `touch:true resolves null for a missing cache key` — case #3: missing-entry contract unchanged.
- Case #1 (happy touch writable) already covered by existing `stores prompt-cache entries and tracks hits` (hitCount + persisted doc stats).

### Notes

- chmod-deny tests guard-skip on win32/root, matching `tests/core/installSummaryAccounting.test.js` convention.
- Not user-facing — no CHANGELOG/docs change needed.

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/core/tokenPipeline.test.js tests/liveness/tokenUtilsLockSpin.test.js tests/manifest/c38RenderedTokens.test.js
  result: 11 pass / 0 fail (3 files)
TEST_PLAN_COVERAGE: all-followed — #1 covered by existing `stores prompt-cache entries and tracks hits` (touch:true, hitCount+1, writable); #2 chmod-deny resolves touchedEntry; #3 missing-key resolves null; #4 `.resolves` regression test.
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - none
NEXT_STATUS_FOR_INDEX: approved
NOTES: Executor model == reviewer model is expected here — PLAN.md Model-Tier Guard Override (single-model host devin/swe-2) is a standing human-approved override; separation was independent subagent review + fresh verification rerun on main. Fix matches SPEC §5 FR-009 exactly; callers (retrieval.js:692, output/index.js:1266) awaited the previously-rejectable call unguarded, so this closes a real crash path.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C78).
