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

- 2026-09-24T17:20+07:00 · milestone: segments-store-green · last-green: 6/6 segments tests + 138/138 observability suite · files: src/core/observability/segments/internal.js, src/core/observability/segments/recovery.js, src/core/observability/segments/retention.js, src/core/observability/segments/readSegments.js, tests/core/observability/segments.test.js · drift: internal.js added inside the declared segments/ dir for shared helpers (timeout, path safety, state file) — same module target
- 2026-09-24T20:01+07:00 · milestone: fix-round-1-green · last-green: 7/7 segments tests (2 new regression assertions RED→GREEN) · files: src/core/observability/segments/readSegments.js, src/core/observability/segments/retention.js, tests/core/observability/segments.test.js · drift: none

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

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Exec006-2 (feature-implementer)
SUMMARY: Implemented the append-only JSONL segment store under `src/core/observability/segments/`: `readSegments.js` (typed AsyncIterable reader with checksum-verified sealed segments, quarantine on mismatch, partial-tail skip, cursor/limit, coverage reporting), `recovery.js` (`recoverTail` partial-row truncation + `recovered:true` meta, `quarantineSegment`), `retention.js` (`appendRecord` with pre-write rotation + post-write retention, `rotateIfNeeded`, `enforceRetention` = age + size + importance + hard total cap + `disabled` typed state), plus `internal.js` shared helpers (bounded IO timeouts, traversal/symlink-safe root resolution, state file, segment enumeration).
TEST_PLAN_FOLLOWED: task §Test Cases — all 6 cases implemented as 6 `it` blocks in tests/core/observability/segments.test.js
FILES_CHANGED:
  - src/core/observability/segments/internal.js: shared helpers — DEFAULT_POLICY, withTimeout bounded IO, resolveRoot/resolveFileInDir (rejects `..`, symlink-escape containment vs real parent), readState/writeState, listSegments (symlinks never followed, foreign names skipped), sha256Buffer, totalSegmentBytes
  - src/core/observability/segments/recovery.js: recoverTail (drops partial tail row, preserves complete prefix, marks recovered:true + recomputes checksum in meta sidecar), quarantineSegment (moves corrupt sealed segment + meta to quarantine/, never falsifies)
  - src/core/observability/segments/retention.js: appendRecord (validateSemanticRecord gate, O_APPEND shared active.jsonl, pre-write rotation at maxSegmentBytes, post-write enforceRetention, disabled latch), rotateIfNeeded (size+age seal via atomic link+unlink, EEXIST seq bump, ENOENT race-tolerant), enforceRetention (age expiry + importance-then-seq cap eviction + hard-cap disabled state)
  - src/core/observability/segments/readSegments.js: readSegments(root, {fromInclusive?, limit?, ioTimeoutMs?}) → AsyncIterable with .coverage {expired_segments, quarantined_segments, corrupt_lines, partial_tail_bytes, cursor_missed, degraded[]} and .ok; sealed-first seq ordering (never wall clock), checksum verify before serving, quarantine on mismatch
  - tests/core/observability/segments.test.js: 6 tests covering rotation+checksum meta, partial-tail recovery + quarantine, hard cap + disabled, unwritable root/io timeout/clock jump/parallel writers, traversal+symlink rejection, retained-only reads + coverage
TESTS_ADDED:
  - tests/core/observability/segments.test.js: rotates at threshold and continues into a fresh sealed segment; recovery preserves the complete prefix and quarantines corrupt sealed segments; hard cap holds under pressure: low-importance evicted first, then disabled; typed degraded results on unwritable root, io timeout, clock jump, parallel writers; rejects path traversal and never follows symlinks outside the root; reads retained facts only and reports expired segment coverage
RED_OUTPUT: |
  FAIL  tests/core/observability/segments.test.js [ tests/core/observability/segments.test.js ]
  Error: Failed to load url ../../../src/core/observability/segments/readSegments.js (resolved id: ../../../src/core/observability/segments/readSegments.js) in .../tests/core/observability/segments.test.js. Does the file exist?
   ❯ loadAndTransform ../../node_modules/vite/dist/node/chunks/dep-BK3b2jBa.js:51969:17
   Test Files  1 failed (1)
        Tests  no tests
VERIFICATION:
  command: ./node_modules/.bin/vitest run tests/core/observability/segments.test.js
  result: 6 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/core/observability/segments.test.js (6 tests) 40ms
    Test Files  1 passed (1)
         Tests  6 passed (6)
  command: ./node_modules/.bin/vitest run tests/core/observability/
  result: 138 pass / 0 fail / exit 0 (schema 9 + privacy 118 + baseline 5 + segments 6 — no sibling regressions)
ISSUES: none — note: `yarn vitest` unavailable in worktree (no local node_modules); ran `./node_modules/.bin/vitest` via a `../../node_modules` symlink to the main repo install. `internal.js` is a fourth file inside the declared `segments/` dir (shared helpers), not a new module target. `appendRecord` added to retention.js beyond the listed Produces — TASK-007 needs a write seam and the task pins only that rotateIfNeeded/enforceRetention keep their signatures (they do).
HANDOFF_TO_REVIEWER: yes — handoff mode, STATUS DONE
NEXT: ready for review

## Reviewer Verdict

- VERDICT: CHANGES-REQUESTED
- REVIEWER_MODEL: devin/swe-2 (executor model unverified — human confirm per Model-Tier Guard Override)
- EXECUTOR_MODEL: devin/swe-2
- VERIFICATION_RERUN: `./node_modules/.bin/vitest run tests/core/observability/segments.test.js` → 6 pass / 0 fail / exit 0 (re-run by reviewer, 2026-09-24)
- FINDINGS:
  - important (P2) — `readSegments.js:81-89,187` cursor-missed behavior contradicts the module's own contract: header states "when the cursor is not found in retained data, all retained records are yielded and coverage.cursor_missed = true", but `emit` drops every record while `cursorPending`, so a missed cursor yields **zero** records. Test 6 asserts only the flag, not the records. Consumers (TASK-008/009/012) cannot tell which semantic is real — fix code or doc, and assert `miss.records` in the test.
  - important (P2) — `retention.js:214-229` `appendRecord` follows a symlinked `active.jsonl`: the pre-write lstat skips rotation when `st.isSymbolicLink()` but `appendFile` then writes through the link, appending outside the storage root. `rotateIfNeeded` rejects the same condition with `unsafe_path` (line 263) — appendRecord must do the same before appending.
  - minor (P3) — `retention.js:135-150` if all 64 link attempts hit EEXIST the loop falls through and writes a meta sidecar for a name that was never sealed; add a post-loop guard.
  - minor (P3) — `coverage.quarantined_segments` is counted per-read only while `expired_segments` is persisted in `_state.json`; asymmetric but acceptable — note only.
- NEXT_STATUS_FOR_INDEX: changes_requested

## Executor Report (fix round 1)

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Fix006-2
SUMMARY: Fixed both important findings and the trivially-safe minor. (1) `readSegments.js` cursor-missed now matches the documented contract: records scanned while the cursor is pending are buffered; if the cursor is found the buffer is discarded, if the scan ends unfound the buffer is flushed (respecting `limit`) with `coverage.cursor_missed = true` — consumers get all retained records. (2) `retention.js` `appendRecord` now rejects a symlinked `active.jsonl` with `unsafe_path` (parity with `rotateIfNeeded`) and appends with `O_WRONLY|O_CREAT|O_APPEND|O_NOFOLLOW` to close the lstat→append TOCTOU window. (3) minor: `sealActive` gained a `linked` post-loop guard — 64 EEXIST collisions now return `{ ok: false, reason: 'seal_conflict' }` instead of writing meta for an unsealed name.
RED_OUTPUT: |
  FAIL  tests/core/observability/segments.test.js > reads retained facts only and reports expired segment coverage
  AssertionError: expected [] to deeply equal [ 4, 5, 6 ]   (miss.records — cursor-missed yielded zero)
  FAIL  tests/core/observability/segments.test.js > refuses to append through a symlinked active.jsonl
  (appendRecord returned ok:true and wrote through the symlink — pre-fix)
  Tests  2 failed | 5 passed (7)
VERIFICATION:
  command: ./node_modules/.bin/vitest run tests/core/observability/segments.test.js
  result: 7 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/core/observability/segments.test.js (7 tests) 39ms
    Test Files  1 passed (1)
         Tests  7 passed (7)
TESTS_ADDED:
  - tests/core/observability/segments.test.js: extended test 6 — `miss.records` must equal all retained records [4,5,6] when cursor_missed; new test `refuses to append through a symlinked active.jsonl` (unsafe_path + outside file untouched + rotateIfNeeded parity)
ISSUES: pre-existing, unrelated — `tests/core/observability/rollout.test.js` docs parity test fails on `yarn docs:render:check` (DRIFT CLAUDE.md / AGENTS.md); reproduced on clean HEAD with my changes stashed, so it predates this fix round (sibling-wave doc drift, not segments code). Segments suite itself: 7/7 green.
HANDOFF_TO_REVIEWER: yes — fix round complete, all critical/important findings addressed
NEXT: ready for re-review

## Reviewer Verdict (round 2)

- VERDICT: APPROVED
- REVIEWER_MODEL: devin/swe-2 (single-model host — executor model identical; PLAN.md human-approved override applies, flagged per contract)
- EXECUTOR_MODEL: devin/swe-2
- VERIFICATION_RERUN: `./node_modules/.bin/vitest run tests/core/observability/segments.test.js` → 7 pass / 0 fail / exit 0 (re-run by reviewer, 2026-09-24)
- FINDINGS:
  - P2 cursor-missed: FIXED — `readSegments.js:88-98,195-202` buffers records while `cursorPending`, discards on hit, flushes all retained records (limit-respecting) with `coverage.cursor_missed = true` on miss; matches documented contract. Regression assertion `miss.records == [4,5,6]` added to test 6.
  - P2 symlinked active.jsonl: FIXED — `retention.js:218-219` rejects `st.isSymbolicLink()` with `unsafe_path` (parity with `rotateIfNeeded`); append now uses `O_WRONLY|O_CREAT|O_APPEND|O_NOFOLLOW` closing the lstat→append TOCTOU. New regression test `refuses to append through a symlinked active.jsonl` verifies unsafe_path + outside file untouched + rotateIfNeeded parity.
  - P3 seal_conflict guard: FIXED — `retention.js:135,153` `linked` flag + post-loop `seal_conflict` return; no meta written for unsealed name.
  - P3 quarantined/expired asymmetry: noted-only finding, unchanged, acceptable.
- NEXT_STATUS_FOR_INDEX: approved

OVERRIDE_APPROVED_BY: human (2026-09-24) — single-model host; reviewer==executor unavoidable; see PLAN.md ## Model-Tier Guard Override
