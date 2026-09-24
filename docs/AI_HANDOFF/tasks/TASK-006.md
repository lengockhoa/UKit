# TASK-006 — Segment store: integrity, recovery, rotation, hard caps

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (W1)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF-FR04, DF-FR05; §7; §10
- Supersedes: `(none)`
- Supersedes by: `(none)`

## Goal

Implement the append-only JSONL segment layer — sealed-segment checksums, partial-tail recovery, rotation/age/size retention with hard total cap, and a typed reader — so recorder failures can never silently bias analysis or harm normal UKit work.

## Target Files

- `src/core/observability/segments/` (new dir) — `readSegments.js` (`readSegments(root, { fromInclusive?, limit? }): AsyncIterable<record>`), `recovery.js` (partial-tail recovery, corrupt-segment quarantine), `retention.js` (rotation + age/size/importance policy + hard cap) — ONE module target
- `tests/core/observability/segments.test.js` (new)

## Progress

<!-- milestone entries per template format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | rotate at threshold and continue | segment reaching rotation threshold seals with metadata + checksum; subsequent writes go to a fresh segment; sealed segments readable via `readSegments` | temp dir |
| 2 | unit | recovery preserves complete prefix | truncating the final JSONL row mid-write (simulated hard kill) → recovery drops the partial row, preserves the complete prefix, marks the segment `recovered: true` in metadata; corrupt sealed segment is quarantined (moved to `quarantine/`), never falsified | temp dir + file surgery |
| 3 | edge | hard cap holds under pressure | writes exceeding hard total cap → oldest low-importance data evicted per policy; if cap still unhittable, recorder reports `disabled` typed state — never unbounded growth | temp dir, tiny caps |
| 4 | edge | unwritable root / clock jump / parallel writers | typed degraded/error result with reason; no unbounded wait (all operations carry timeout); clock jump does not reorder by wall clock; two concurrent writers produce visible sequence gaps, no interleaved corrupt rows | temp dir |
| 5 | edge | traversal/symlink safety | segment filename containing `../` or a symlinked root escaping the storage root is rejected; reads never follow outside root | temp dir |
| 6 | regression | rebuild from retained only | deleting the oldest expired segment then reading yields records strictly from retained facts; reader reports `coverage: { expired_segments: n }` — no claim of reproducibility over expired data | temp dir |

## Test Files

- `tests/core/observability/segments.test.js` (new)

## Verification Commands

```bash
yarn vitest run tests/core/observability/segments.test.js
```

Lint/typecheck: N/A (no such script in package.json).

## Acceptance Criteria

- [ ] `readSegments` exists with SPEC §8 signature (AsyncIterable of validated records).
- [ ] Sealed segments carry checksum + writer/boot sequence metadata; recovery/quarantine semantics per test 2.
- [ ] Retention = age + size + hard total cap + importance, all under temp-dir tests.
- [ ] No per-event fsync; documented lost-tail window in module header (never claim zero critical drops without fault evidence).
- [ ] Tests PASS after RED.

## Dependencies

- TASK-003 (validates records read from segments), TASK-004 (`sanitizeObserved` gates what may be persisted — segment writer validates inputs passed through it)

## Interfaces

- Consumes: `validateSemanticRecord` (TASK-003); `sanitizeObserved` output records (TASK-004)
- Produces: `readSegments(root, opts): AsyncIterable<record>` (TASK-008 analytics, TASK-009 support snapshot source, TASK-012 evaluation corpus loader); `rotateIfNeeded`, `enforceRetention(root, policy)` from `retention.js` (TASK-007 writer calls); `recoverTail(segmentPath)` from `recovery.js`.

---

## Discussion

### 2026-09-24 · planner · unic-smart (devin/swe-2)
→ @executor: storage root resolution uses existing `src/core/runtimePaths.js` exports (read it first — do not invent a new root scheme). Same-wave partner TASK-007 (recorder) calls into this module; you own the file, it owns its own — keep `retention.js`'s function signatures exactly as listed under Produces so TASK-007 can import without reading your tests.

---

<!-- Phase 3 executor append `## Executor Report` below this separator. -->
