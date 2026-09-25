# TASK-011 — JSONL sidecars: lock rollout-receipts + retriever-lanes write lanes (C79-13/14)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-013, FR-014
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Two bounded JSONL sidecars do unlocked append→stat→read→rewrite: `appendRolloutReceipt` (concurrent writers silently lose receipts; mid-write death leaves torn JSONL) and `emitRetrieverLaneTelemetry` (stat→read→truncate→append race destroys concurrent appends). Both keep their "never break the caller" swallow contract — but writes now happen under `withFileLock` so a failure drops a whole record, never a torn/lost file.

## Target Files

- `src/core/memory/memoryFlags.js:65-83` — wrap append→stat→rotate inside `withFileLock(file, ...)`; all failures still swallowed (receipt dropped, never half-written).
- `src/core/codeintel/retriever.js:295-308` — make `emitRetrieverLaneTelemetry` async; stat→read→truncate→append under `withFileLock`; keep try/catch swallow-all. Verify the call site `await`s it (call site ~:273 in `retrieve`'s async flow).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | append one receipt | JSONL has one valid line, whitelisted fields only | tmp root |
| 2 | regression | N concurrent appendRolloutReceipt during rotation | every appended receipt survives OR is wholly absent — file parses, no torn line, count >= appended-rotated | 20 parallel appends + oversized file |
| 3 | regression | N concurrent emitRetrieverLaneTelemetry | lane-stats file parses; no interleaved/torn lines; newest ~2000 lines kept after cap | parallel retrieve calls / direct emit calls |
| 4 | edge (error kind) | lock-wait expiry / unwritable dir | function resolves (swallow contract), caller unaffected | pre-held lock or chmod'd dir |
| 5 | edge (rotation boundary) | file exactly at 64KB / 256KB cap | rotation trims to KEEP_LINES, appended line present | fixture at boundary |

## Test Files

- `tests/core/memoryFlags.test.js` — cases 1, 2, 4, 5 (file exists).
- `tests/index/retrieverTelemetry.test.js` — cases 3, 5 (file exists).

## Verification Commands

```bash
yarn vitest run tests/core/memoryFlags.test.js tests/index/retrieverTelemetry.test.js tests/consistency/memoryFlagsParity.test.js tests/core/retrieverRrf.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] No torn JSONL under concurrent writers (either lane).
- [ ] Swallow contract preserved — telemetry failures never propagate.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `withFileLock` from `src/core/fileOps.js` (import already available in-memory lane; add import to retriever).
- Produces: `emitRetrieverLaneTelemetry` becomes async (internal — verify no sync callers); `appendRolloutReceipt(root, receipt)` signature + swallow contract unchanged.

---

## Discussion

(chưa có comment)
