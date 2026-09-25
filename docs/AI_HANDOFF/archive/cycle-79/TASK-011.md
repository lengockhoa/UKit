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
- 2026-09-25T23:14:42+0700 · milestone: locked JSONL sidecars (RED→GREEN) · last-green: vitest 4 files / 52 tests pass incl. concurrency+lock-expiry cases · files: src/core/memory/memoryFlags.js, src/core/codeintel/retriever.js, tests/core/memoryFlags.test.js, tests/index/retrieverTelemetry.test.js · drift: none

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


## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:task (Exec011-2)
SUMMARY: Wrapped the two unlocked JSONL sidecar mutations in withFileLock: appendRolloutReceipt now runs append→stat→rotate inside the lock; emitRetrieverLaneTelemetry is async, awaits stat→read→truncate→append under the lock, and retrieve() awaits it. Swallow contract preserved — expired lock waits drop the whole record (journaled), never a torn file.
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 covered (1 & 5 in memoryFlags incl. exact-64KB boundary; 2 via 20 staggered concurrent appends on ~8MB oversized file; 3 via 8 parallel node processes on ~280KB seed; 4 via in-process held lock past the 5s budget + existing unwritable-file case)
FILES_CHANGED:
  - src/core/memory/memoryFlags.js: append→stat→rotate wrapped in withFileLock; added fileOps import
  - src/core/codeintel/retriever.js: emitRetrieverLaneTelemetry async + withFileLock around stat→read→truncate→append; call site now awaits; dropped unused fsSync import
  - tests/core/memoryFlags.test.js: +3 tests (concurrent-appends regression, held-lock drop/journal, 64KB boundary)
  - tests/index/retrieverTelemetry.test.js: +2 tests (8-proc concurrency regression, 256KB rotation boundary)
TESTS_ADDED:
  - tests/core/memoryFlags.test.js: keeps every receipt under 20 concurrent appends on an oversized file; resolves cleanly when the receipt lock is held beyond the wait budget; appends without rotating when the file sits exactly at the 64KB cap
  - tests/index/retrieverTelemetry.test.js: parallel retrieve() processes keep every telemetry event under rotation; keeps the newest ~2000 lines once the file exceeds the 256KB cap
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/core/memoryFlags.test.js tests/index/retrieverTelemetry.test.js tests/consistency/memoryFlagsParity.test.js tests/core/retrieverRrf.test.js
  result: 52 pass / 0 fail (exit 0)
  output_excerpt: |
    ✓ tests/core/retrieverRrf.test.js (8 tests)
    ✓ tests/index/retrieverTelemetry.test.js (5 tests)
    ✓ tests/core/memoryFlags.test.js (17 tests)
    ✓ tests/consistency/memoryFlagsParity.test.js (22 tests)
    Test Files  4 passed (4)
         Tests  52 passed (52)
  red_evidence: |
    Pre-fix: concurrency test lost a receipt (expected 20, got 19 — staggered
    append wiped by truncating rewrite); held-lock test failed ENOENT on
    lock-drops journal (lock ignored); retriever cross-proc test: expected 8
    events, got 0 (concurrent truncate+append destroyed every line).
ISSUES: none — emitRetrieverLaneTelemetry order kept per spec (stat→read→truncate→append); receipt lane kept its original append-first order per Target Files.
HANDOFF_TO_REVIEWER: yes — task completion, pending_review
NEXT: ready for review
```
(chưa có comment)

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (single-model host — same-model refusal overridden by human-approved PLAN.md override)
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: ./node_modules/.bin/vitest run tests/core/memoryFlags.test.js tests/index/retrieverTelemetry.test.js tests/consistency/memoryFlagsParity.test.js tests/core/retrieverRrf.test.js
  result: 52 pass / 0 fail (4 files, exit 0)
TEST_PLAN_COVERAGE: all-followed — cases 1/2/4/5 in memoryFlags.test.js (incl. exact-64KB boundary + held-lock journal), case 3 via 8-proc subprocess test in retrieverTelemetry.test.js; red_evidence contains real failing output (19/20 lost, 0/8 events)
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - file: tests/core/memoryFlags.test.js:216 — boundary test's `lines.length <= 200 + 1` cannot distinguish rotated vs not-rotated (65 seed lines fit under KEEP=200 either way); the appended-line assertion is the real check. Harmless — could use a seed > KEEP to sharpen.
NOTES: Diff is minimal and correct: append→stat→rotate and stat→read→truncate→append each run as one mutation under the shared `withFileLock` helper; fail-closed expiry drops whole records (journaled to `.lock-drops.jsonl`) preserving the swallow contract. `emitRetrieverLaneTelemetry` correctly became async and its only call site (retriever.js:446) awaits it; `fsSync` removed cleanly. Comments updated to match new durability semantics.
NEXT_STATUS_FOR_INDEX: approved_minor

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
