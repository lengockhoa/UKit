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
