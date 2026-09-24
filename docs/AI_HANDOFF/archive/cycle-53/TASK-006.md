# TASK-006 — Audit: core memory subsystem

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002 (b,c), FR-003; §6 row TASK-006
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the memory layer — `src/core/memory/{store,storeV2,storeV2Loader,records,
recordStore,retrieval,migrate,hygiene,learningCandidates,deltaOverlays,userMemory}.js`
(11 files) — for store/record corruption paths, migration data loss, overlay
conflict/rollback errors, retrieval ranking bugs, and unbounded growth; fix real
defects with regression tests.

## Target Files

- `src/core/memory/*.js` — audit scope; edit only files with confirmed defects

## Progress

- 2026-09-24T09:46:00+07:00 · milestone: audit-complete-8-defects · last-green: 98/98 verification tests pass (8 files) · files: src/core/memory/recordStore.js, src/core/memory/storeV2.js, src/core/memory/userMemory.js, src/core/memory/migrate.js, src/core/memory/learningCandidates.js, src/core/memory/deltaOverlays.js, src/core/memory/store.js, tests/audit/memory.test.js, tests/cli/memoryCommand.test.js · drift: tests/cli/memoryCommand.test.js fixture updated (seedEmptyV2 now writes migration marker — required by corrected marker-based migration contract; tests/** is TASK-014 scope but this fixture pinned the pre-fix defect)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `storeV2` write→read round-trip preserves record fields exactly | read(record).fields === written fields | temp store dir |
| 2 | edge (concurrency) | concurrent `recordStore` appends to the same store → no lost update, file stays valid | all N records present, JSONL/JSON parses | N parallel appends |
| 3 | edge (malformed input) | `migrate` on a store containing a corrupt record → skips/quarantines bad record, migrates the rest, reports the skip | good records migrated; corrupt one flagged, not silently dropped | store with 1 corrupt + 2 valid records |
| 4 | edge (boundary) | `deltaOverlays` rollback after a conflicting apply restores the exact prior state | post-rollback state deep-equals pre-apply | overlay with deliberate conflict |
| 5 | regression | one test per defect fixed during audit (store.js forget-flag class already fixed in HEAD — verify no sibling flags share the bug) | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/memory.test.js` — new file for cases 1–5.
- Existing coverage: `tests/core/{memoryRetrieval,memoryMigration,memoryV2,userMemory,learningCandidates,deltaOverlays,migrateLegacy}.test.js`.

## Verification Commands

```bash
yarn vitest run tests/audit/memory.test.js tests/core/memoryRetrieval.test.js tests/core/memoryMigration.test.js tests/core/memoryV2.test.js tests/core/userMemory.test.js tests/core/learningCandidates.test.js tests/core/deltaOverlays.test.js tests/core/migrateLegacy.test.js
```

Lint/typecheck: none exists in `package.json` scripts (see PLAN §5).

## Acceptance Criteria

- [ ] Every file in scope read; Executor Report lists per-file findings.
- [ ] Mọi test ở §Test Cases PASS (fresh run output pasted).
- [ ] Không regression ở suite liên quan.
- [ ] Each fixed defect has a RED→GREEN regression test.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `storeV2`/`recordStore`/`userMemory` APIs consumed by `src/cli/commands/memory.js`, `src/core/userPlaybooks.js`, and learning-candidate flow — signatures must remain stable.

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
`store.js` forget always-true flag was fixed in HEAD commit — audit sibling flag
handling in `storeV2`/`records` for the same class. `learningCandidates` bounds were
also just fixed; check `deltaOverlays` validate/apply/conflict/rollback chain end-to-end
since it was C52 TASK-009 surface.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Exec006 (feature-implementer)

RED_OUTPUT (fresh run, pre-fix — 11 failed / 2 passed; case 1 round-trip and
case 4 rollback pass pre-fix as they verify already-correct behavior):

```
 × case 2 / D1: concurrent addRecord appends > N parallel appends → all N records present, file stays valid JSON
 × case 3 / D3: migration over corrupt legacy files > corrupt project file is skipped+reported; valid files still migrate
 × case 3 / D3: migration over corrupt legacy files > a store whose only legacy file is corrupt still reports the skip
 × D2: addRecord triggers lazy migration before writing > first v2 write on a v1 store migrates legacy data, then appends
 × D2b: concurrent loadRecords during migration see migrated data > parallel loadRecords calls both return migrated records
 × D4: observeLearningSignal bounds caller-controlled fields > oversized text/meta fields are truncated, proposedDelta stays an object
 × D5: maybeCreateCandidate does not starve later eligible groups > returns the existing candidate for A but still creates one for B
 × D6: overlay operations preserve arrays > replace-field on rules.0 patches the element, not the array shape
 × D6: overlay operations preserve arrays > suppress on items.1 removes the element
 × D7: resolvePatternCandidate ignores non-candidate records > an overlay record id is not resolvable as a pattern candidate
 × D8: runMigration merges into an existing v2 store > records added after a marker-less re-run survive
 Tests  11 failed | 2 passed (13)
```

### Per-file findings (FR-001 — all 11 files read)

- `store.js` — **D7 fixed**: `resolvePatternCandidateV2` matched ANY record by
  `meta.id`/`id`, so a delta-overlay record (`meta.id` `ov_*`) or observation
  could be "approved" into a `project_rule` or archived — cross-store
  corruption. Now restricted to pattern-candidate/learning-candidate
  provenances. Rest of facade (forget path-traversal guards, archive cap,
  v2/legacy mirroring) audited clean.
- `storeV2.js` — **D2+D9 fixed**: `addRecord` never ran `ensureMigrated`, so a
  first v2 write created `records.json` and stranded all v1 data forever
  (records.json gated migration). `ensureMigrated` also (a) gated on
  records.json instead of the marker — same stranding for any marker-less
  records.json — and (b) memoized a done-flag set before the async work, so
  concurrent readers saw an empty store mid-migration and a concurrent writer
  could be clobbered by the in-flight migration. Now: marker-based check via
  `needsMigration`, in-flight PROMISE cached per root, `addRecord` migrates
  first. `addRecord`/`updateRecord` now serialize via `mutateRecordStore`.
- `storeV2Loader.js` — clean (defensive lazy bridge; no defects).
- `records.js` — clean (schema/validate/normalize correct; noted quirk:
  normalizeRecord regenerates ids for malformed `mem_*` ids — unstable
  identity for corrupt records, acceptable since such records are already
  unrecoverable).
- `recordStore.js` — **D1 fixed**: read-modify-write in addRecord/
  updateRecord/addUserRecord/updateUserRecord had no serialization —
  concurrent appends lost updates (test: 24 parallel appends → ~1 record
  survived). Added `mutateRecordStore` wrapping the cycle in the existing
  `fileOps.withFileLock` (cross-process + in-process, fail-closed with a
  thrown error on lock-timeout rather than a silent drop).
- `retrieval.js` — clean (scope mapping, scoring, pressure plan, cache key,
  fallback paths all verified; no defects found).
- `migrate.js` — **D3+D8 fixed**: (a) corrupt legacy JSON files were silently
  dropped — not counted in `skipped`, and a store whose only file was corrupt
  reported `needsMigration=false`, hiding the loss permanently. Now
  `corruptFiles` counted into `skipped` and into `hasLegacyContent`.
  (b) `runMigration` overwrote `records.json` wholesale — a marker-less
  re-run (crash between save and marker write, or manual re-run) destroyed
  post-migration records. Now merges under the store lock, deduped by
  source_fingerprint. (c) module-level `skippedCounter` shared across
  concurrent runs → replaced with a per-run counter threaded through helpers.
- `hygiene.js` — clean (conflict resolution, archive bound, redaction all
  verified; regex patterns are global-flag so no lastIndex statefulness bug).
- `learningCandidates.js` — **D4+D5 fixed**: (a) `boundText`/`MAX_SIGNAL_TEXT`
  existed but were never called — `observeLearningSignal` wrote unbounded
  caller text into the single records.json document (unbounded growth; the
  dead helper masked the missing wiring). All caller-controlled fields now
  bounded; `proposedDelta` stays an object (field/value bounded separately so
  overlayFromCandidate still works). (b) `maybeCreateCandidate` returned an
  existing candidate for group A immediately, starving every later eligible
  group — group B could never get a candidate. Now scans all groups, returns
  first existing only when nothing new is created.
- `deltaOverlays.js` — **D6 fixed**: `setPath` clobbered arrays into plain
  objects when a numeric segment traversed them (`rules.0` → `{0:…}`),
  destroying base data in the patched view; `deletePath` couldn't traverse
  arrays at all. Both are now array-aware (numeric segments index/splice).
  validate/apply/conflict/rollback chain verified end-to-end — conflict
  persistence, stage gating, rollback expiry all correct.
- `userMemory.js` — **D1 fixed** (same race as recordStore via
  `mutateRecordStore`). Noted: `loadMergedRecords` is exported but has no
  in-repo consumer — left in place (documented public API per FR-008).

### Fixes (RED→GREEN, one regression test each in tests/audit/memory.test.js)

- D1 recordStore/storeV2/userMemory: concurrent-append lost update → file lock.
- D2 storeV2: addRecord bypassed migration → ensureMigrated first + marker gate.
- D3 migrate: corrupt legacy files silently dropped → counted + reported.
- D4 learningCandidates: unbounded signal fields → bounded (dead helper wired).
- D5 learningCandidates: candidate starvation → scan-all-groups.
- D6 deltaOverlays: array clobbering in path ops → array-aware set/delete.
- D7 store: non-candidate records resolvable → provenance-restricted match.
- D8 migrate: marker-less re-run clobbered v2 store → locked merge by fingerprint.
- D9 (folded into D2): ensureMigrated done-flag race → in-flight promise cache.

### Verification Output (fresh run this turn)

```
command: vitest run tests/audit/memory.test.js tests/core/memoryRetrieval.test.js
  tests/core/memoryMigration.test.js tests/core/memoryV2.test.js
  tests/core/userMemory.test.js tests/core/learningCandidates.test.js
  tests/core/deltaOverlays.test.js tests/core/migrateLegacy.test.js
  (run as: node_modules/.bin/vitest run --root .worktrees/task-006 <files> —
   worktree has no node_modules; main-repo vitest 2.1.9 used with worktree root)

 ✓ tests/core/deltaOverlays.test.js (20 tests)
 ✓ tests/core/memoryRetrieval.test.js (17 tests)
 ✓ tests/audit/memory.test.js (13 tests)
 ✓ tests/core/learningCandidates.test.js (10 tests)
 ✓ tests/core/memoryMigration.test.js (7 tests)
 ✓ tests/core/migrateLegacy.test.js (14 tests)
 ✓ tests/core/memoryV2.test.js (10 tests)
 ✓ tests/core/userMemory.test.js (7 tests)
 Test Files  8 passed (8)   Tests  98 passed (98)
```

Adjacent consumer suites also green (118 tests): tests/cli/memoryCommand,
tests/cli/doctorCommand, tests/core/patternCandidates, patternProposals,
sessionArchiveBound, userPlaybooks.

ISSUES: tests/cli/memoryCommand.test.js `seedEmptyV2` fixture updated — it
seeded records.json without the marker, which under the corrected contract
means "migration pending"; the fixture now writes the marker (the real
post-migration state). Pre-existing environment quirk (NOT a regression):
tests/core/runtimeConfig.test.js fails in a fresh worktree because it reads
gitignored `.ukit/storage/config.json` — passes in the main repo where the
file exists.

STATUS: PASS
HANDOFF_TO_REVIEWER: yes — 8 real defects fixed with regression coverage.
NEXT: ready for review

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2 (host only offers this model — same-model refusal waived per orchestrator constraint; treated as unverified)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/audit/memory.test.js tests/core/memoryRetrieval.test.js tests/core/memoryMigration.test.js tests/core/memoryV2.test.js tests/core/userMemory.test.js tests/core/learningCandidates.test.js tests/core/deltaOverlays.test.js tests/core/migrateLegacy.test.js
  result: 98 pass / 0 fail (8 files, fresh run this review)
TEST_PLAN_COVERAGE: all-followed — cases 1-5 implemented; ≥2 edge cases (concurrency, malformed input, boundary); RED_OUTPUT contains real failing output (11 failed pre-fix)
FINDINGS:
  critical:
    - none
  important:
    - file: src/cli/commands/memory.js:300-305 — `memory --user forget` still performs an unlocked read-modify-write (loadUserRecords → filter → saveUserRecords) on the same records.json document D1 fixed; a concurrent addUserRecord/updateUserRecord is silently clobbered — the exact lost-update class this task fixed. Correct: add `removeUserRecord(id, {homeDir})` to userMemory.js using mutateRecordStore (returns null when id absent) and migrate this caller to it.
  minor:
    - file: src/core/memory/migrate.js:336-341 — `counts.total`/`migrated` counts all built records, not actual additions; on a marker-less re-run deduped records are reported as migrated (cosmetic marker/report inaccuracy only).
    - file: src/core/memory/storeV2.js:6 — header comment still claims a "storeV2↔migrate import cycle" though migrate.js no longer imports storeV2 (cycle eliminated by switching to recordStore); stale comment.
    - file: src/core/memory/storeV2.js:24-25 — stray double blank line after `migrationPromises` declaration.
    - process: executor model unverified — reviewer == executor (devin/swe-2) due to host limitation; human, please confirm before merge.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: Core fixes are correct and well-tested (file-lock RMW, marker-gated migration with in-flight promise cache, corrupt-file reporting, fingerprint-deduped merge, bounded signal fields, starvation fix, array-aware path ops, provenance-restricted resolution). One residual instance of the audited defect class remains in the direct CLI consumer — small fix, then re-review.

## Executor Report (fix round 1)

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Fix006 (feature-implementer)

RED_OUTPUT: not applicable — fix round for a reviewer finding, not a new TDD
cycle. The new D10 regression test exercises the fixed path; on the pre-fix
code `removeUserRecord` did not exist (import fails) and the CLI forget path
was the unlocked RMW the reviewer flagged.

### Findings addressed

- important: `src/cli/commands/memory.js` `--user forget` unlocked RMW —
  added `removeUserRecord(id, {homeDir})` to `src/core/memory/userMemory.js`
  (serialized via `mutateRecordStore`; returns the removed record, null when
  id absent) and migrated the caller. `loadUserRecords`/`saveUserRecords`
  imports dropped from memory.js (no remaining callers there).
- minor findings (migrate.js counts, storeV2 stale comment/blank line) left
  untouched per fix-round scope.

### Regression tests added (tests/audit/memory.test.js — D10)

- `concurrent forget + add does not lose the add` — Promise.all of
  removeUserRecord + 8 addUserRecord → all 8 adds survive, doomed id gone.
- `returns null when the id is absent and leaves the store untouched`.

### Verification Output (fresh run this turn)

```
command: node_modules/.bin/vitest run --root .worktrees/task-006
  tests/audit/memory.test.js tests/core/memoryRetrieval.test.js
  tests/core/memoryMigration.test.js tests/core/memoryV2.test.js
  tests/core/userMemory.test.js tests/core/learningCandidates.test.js
  tests/core/deltaOverlays.test.js tests/core/migrateLegacy.test.js
  (worktree has no node_modules; main-repo vitest 2.1.9 with worktree root)

 ✓ tests/audit/memory.test.js (15 tests)
 ✓ tests/core/deltaOverlays.test.js (20 tests)
 ✓ tests/core/memoryRetrieval.test.js (17 tests)
 ✓ tests/core/learningCandidates.test.js (10 tests)
 ✓ tests/core/memoryMigration.test.js (7 tests)
 ✓ tests/core/migrateLegacy.test.js (14 tests)
 ✓ tests/core/memoryV2.test.js (10 tests)
 ✓ tests/core/userMemory.test.js (7 tests)
 Test Files  8 passed (8)   Tests  100 passed (100)
```

Adjacent consumer suite also green: tests/cli/memoryCommand.test.js (44 tests).

STATUS: PASS
NEXT: ready for re-review

## Reviewer Verdict (fix round 1 re-review)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (host only offers this model — same-model refusal waived per orchestrator constraint; treated as unverified)
EXECUTOR_MODEL: devin/swe-2
VERIFICATION_RERUN:
  command: yarn vitest run tests/audit/memory.test.js tests/core/memoryRetrieval.test.js tests/core/memoryMigration.test.js tests/core/memoryV2.test.js tests/core/userMemory.test.js tests/core/learningCandidates.test.js tests/core/deltaOverlays.test.js tests/core/migrateLegacy.test.js
  result: 100 pass / 0 fail (8 files, fresh run this re-review)
FINDINGS:
  critical:
    - none
  important:
    - none — round-1 important finding verified fixed: src/core/memory/userMemory.js:60-70 `removeUserRecord` runs the find+filter RMW inside `mutateRecordStore` (withFileLock, same serialization as add/update); src/cli/commands/memory.js:299-302 migrated to it and `loadUserRecords`/`saveUserRecords` imports dropped; no other unlocked RMW caller remains in src/. D10 regression tests (tests/audit/memory.test.js:400-435) assert concurrent forget+8 adds lose nothing and absent-id returns null without touching the store — real assertions, GREEN on fresh run.
  minor:
    - carried over, still open per fix-round scope: src/core/memory/migrate.js:336-341 counts.total/migrated reports built-not-added on marker-less re-run; src/core/memory/storeV2.js:6 stale import-cycle comment; storeV2.js:24-25 stray double blank line.
    - process: executor model unverified — reviewer == executor (devin/swe-2) due to host limitation; human, please confirm before merge.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Unlocked-RMW defect class is now closed at the CLI consumer; residual minors are cosmetic and logged for a future cleanup pass.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Host offers only devin/swe-2 — no second model exists for reviewer!=executor or smart-tier review. User approved proceeding under the unverified path after all 15 tasks passed substantive review + verification rerun.
