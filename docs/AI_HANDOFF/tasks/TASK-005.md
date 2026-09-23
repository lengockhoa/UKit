# TASK-005 — recordStore extraction + userMemory store

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (approach 5)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007, FR-008, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Extract the v2 record-document read/write core out of `storeV2.js` into a reusable
`recordStore.js`, then build `userMemory.js` — the canonical user-scope memory API at
`~/.ukit/storage/memory/v2/records.json` — plus `loadMergedRecords` (project ++ user,
user wins id collision).

## Target Files

- `src/core/memory/recordStore.js` — (new) `readRecordStore(recordsPath)` →
  `{records, invalidSkipped}` (tolerant: missing → `{records:[]}`, unparseable →
  `{records:[], invalidSkipped:1}`, per-record `normalizeRecord` skip) and
  `writeRecordStore(recordsPath, records)` → normalize + atomic
  `{schemaVersion: 2, records}` write via `fileOps.writeJson`. Logic moved verbatim
  from `storeV2.js` `readStore`/`saveRecords`.
- `src/core/memory/storeV2.js` — delegate `readStore`/`saveRecords` internals to
  `recordStore.js`; keep every public signature `(projectRoot, …)` and the lazy
  `ensureMigrated` flow unchanged.
- `src/core/memory/userMemory.js` — (new) `loadUserRecords`, `saveUserRecords`,
  `addUserRecord`, `updateUserRecord`, `getUserRecord`, `queryUserRecords`,
  `userMemoryStats` (all take `{homeDir}={}` and resolve via `buildUserPaths`), and
  `loadMergedRecords(projectRoot, {homeDir}={})` → `loadRecords(projectRoot)` ++
  `loadUserRecords` with user record winning on id collision. No v1→v2 migration.

## Progress

- 2026-09-23T12:17:30+07:00 · milestone: recordStore+userMemory GREEN · last-green: vitest 24/24 (userMemory 7, memoryV2 10, memoryMigration 7) · files: src/core/memory/recordStore.js, src/core/memory/userMemory.js, src/core/memory/storeV2.js, tests/core/userMemory.test.js · drift: none


## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | user CRUD round-trip | `addUserRecord({type:'procedure',scope:'user',text:'always rebase'})` → `loadUserRecords` returns it; `getUserRecord(id)` matches; `updateUserRecord(id,{status:'archived'})` persists | tmp homeDir |
| 2 | edge (missing data) | absent records.json | `loadUserRecords` on empty home → `[]`, no throw; `userMemoryStats` → `total:0` | tmp homeDir, no files |
| 3 | edge (precedence/collision) | merged user wins id | same `id` record in project + user stores → `loadMergedRecords` returns the user copy once | tmp project + tmp home |
| 4 | regression | storeV2 API unchanged | existing `tests/core/memoryV2.test.js` + `memoryMigration.test.js` stay green against the delegated implementation | repo suite |

## Test Files

- `tests/core/userMemory.test.js` — (new).
- `tests/core/memoryV2.test.js`, `tests/core/memoryMigration.test.js` — regression only.

## Verification Commands

```bash
yarn test tests/core/userMemory.test.js tests/core/memoryV2.test.js tests/core/memoryMigration.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] `storeV2.js` public API and lazy migration unchanged.
- [ ] User store writes atomically via `writeJson` (tmp+rename).
- [ ] No regression in memory suites.

## Dependencies

- TASK-001 (`buildUserPaths`)

## Interfaces

- Consumes: `buildUserPaths({homeDir?}={})` (TASK-001); `createRecord`,
  `normalizeRecord` from `records.js`; `readJsonIfExists`, `writeJson` from
  `fileOps.js`; `loadRecords` from `storeV2.js`.
- Produces: `readRecordStore(recordsPath)`, `writeRecordStore(recordsPath, records)`;
  user-memory API `loadUserRecords/saveUserRecords/addUserRecord/updateUserRecord/
  getUserRecord/queryUserRecords/userMemoryStats (…,{homeDir}={})`;
  `loadMergedRecords(projectRoot,{homeDir}={}) → record[]` — consumed by TASK-008.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
`ensureMigrated` stays in `storeV2.js` — the user store has no v1 legacy, so
`userMemory.js` must NOT trigger migration. `PATCHABLE_FIELDS` list moves with the
update logic or is imported by userMemory — keep one copy (export from recordStore or
records.js, executor's choice; do not duplicate the constant).

---

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:ExecT005
SUMMARY: Extracted the v2 record-document core into recordStore.js (readRecordStore/writeRecordStore + shared PATCHABLE_FIELDS/isRawRecord/applyRecordPatch), delegated storeV2.js internals to it with public API + lazy migration unchanged, and added userMemory.js (user CRUD/query/stats at ~/.ukit/storage/memory/v2/records.json, no migration) plus loadMergedRecords (project ++ user, user wins id collision).
TEST_PLAN_FOLLOWED: task §Test Cases — all 4 covered (CRUD round-trip, absent file, merged user-wins, storeV2 regression) plus corrupt-file, schemaVersion-2 doc, query/stats, and normalize-drop cases.
FILES_CHANGED:
  - src/core/memory/recordStore.js: new — readRecordStore/writeRecordStore (verbatim from storeV2 readStore/saveRecords), PATCHABLE_FIELDS, isRawRecord, applyRecordPatch
  - src/core/memory/storeV2.js: readStore/saveRecords/updateRecord delegate to recordStore.js; signatures and ensureMigrated flow unchanged
  - src/core/memory/userMemory.js: new — loadUserRecords/saveUserRecords/addUserRecord/updateUserRecord/getUserRecord/queryUserRecords/userMemoryStats ({homeDir}={}) + loadMergedRecords
  - tests/core/userMemory.test.js: new — 7 tests
TESTS_ADDED:
  - tests/core/userMemory.test.js: user CRUD round-trip; absent records.json; corrupt records.json; schemaVersion-2 atomic doc + query/stats; saveUserRecords normalize-drop; merged user-wins id collision; empty user store merge
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/core/userMemory.test.js tests/core/memoryV2.test.js tests/core/memoryMigration.test.js
  result: 24 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/core/memoryV2.test.js (10 tests) 33ms
    ✓ tests/core/userMemory.test.js (7 tests) 36ms
    ✓ tests/core/memoryMigration.test.js (7 tests) 50ms
    Test Files  3 passed (3)
    Tests  24 passed (24)
ISSUES: none — PATCHABLE_FIELDS exported once from recordStore.js (per Discussion); applyRecordPatch error prefix renamed to applyRecordPatch: (no test pins the old string).
HANDOFF_TO_REVIEWER: yes — handoff mode, STATUS DONE
NEXT: ready for review
```

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported; same-model gateway — isolation unsatisfiable on this host)
VERIFICATION_RERUN:
  command: ./node_modules/.bin/vitest run tests/core/userMemory.test.js tests/core/memoryV2.test.js tests/core/memoryMigration.test.js
  result: 24 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — 4/4 required cases (CRUD round-trip, absent file, merged user-wins, storeV2 regression) + corrupt-file, schemaVersion-2 doc, query/stats, normalize-drop; all real assertions; BUT Executor Report has no RED_OUTPUT field — no pasted failing-test output, so TDD red phase is unproven (TASK-001/002 reports included it)
FINDINGS:
  critical: none
  important:
    - file: docs/AI_HANDOFF/tasks/TASK-005.md (Executor Report) — missing RED_OUTPUT; re-run the new tests against pre-implementation code (or git stash) and paste real failure output, or justify N/A
  minor:
    - file: src/core/memory/recordStore.js:81 — applyRecordPatch error prefix renamed from `updateRecord:` to `applyRecordPatch:`; no test pins the string, verified by grep — no action needed
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: executor model unverified — human, please confirm before merge (same-model gateway). Code itself is correct: recordStore extraction is verbatim, storeV2 public API + lazy ensureMigrated flow unchanged, userMemory has no migration path, PATCHABLE_FIELDS exported once per Discussion, loadMergedRecords user-wins verified by test. Sole blocker is the missing RED_OUTPUT evidence.

## Executor Report (fix round 1)

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:FixT005
SUMMARY: Reconstructed real RED evidence for the sole reviewer finding (missing RED_OUTPUT). No code change — code verified correct by reviewer.
RED_OUTPUT: |
  Method: in-worktree revert was attempted first (moved recordStore.js/userMemory.js to /tmp, `git checkout 6eb42e31 -- src/core/memory/storeV2.js`), but vitest's resolver silently fell back to the main repo's copies of the impl files and the suite passed — unusable evidence. Honest RED was instead produced in an isolated tree: `git archive 6eb42e31 | tar -x -C /tmp/t005-pre` (pre-impl commit, parent of impl commit f58a2a6f) + `git show f58a2a6f:tests/core/userMemory.test.js` copied in + node_modules symlinked to the main repo.
  command: cd /tmp/t005-pre && ./node_modules/.bin/vitest run tests/core/userMemory.test.js
  result: 1 failed suite / 0 tests collected — module under test does not exist at pre-impl commit
  output_excerpt: |
     RUN  v2.1.9 /private/tmp/t005-pre

     ❯ tests/core/userMemory.test.js (0 test)

    ⎯⎯⎯⎯⎯⎯ Failed Suites 1 ⎯⎯⎯⎯⎯⎯⎯

     FAIL  tests/core/userMemory.test.js [ tests/core/userMemory.test.js ]
    Error: Failed to load url ../../src/core/memory/userMemory.js (resolved id: ../../src/core/memory/userMemory.js) in /private/tmp/t005-pre/tests/core/userMemory.test.js. Does the file exist?
     ❯ loadAndTransform ../../../Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/node_modules/vite/dist/node/chunks/dep-BK3b2jBa.js:51969:17

     Test Files  1 failed (1)
          Tests  no tests
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/core/userMemory.test.js tests/core/memoryV2.test.js tests/core/memoryMigration.test.js
  result: 24 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/core/userMemory.test.js (7 tests) 31ms
    ✓ tests/core/memoryV2.test.js (10 tests) 30ms
    ✓ tests/core/memoryMigration.test.js (7 tests) 42ms
    Test Files  3 passed (3)
    Tests  24 passed (24)
FILES_CHANGED:
  - docs/AI_HANDOFF/tasks/TASK-005.md: appended this fix-round report (RED_OUTPUT evidence only)
ISSUES: none — worktree impl files restored via `git checkout HEAD -- src/core/memory/`; `git status` clean for src/.
HANDOFF_TO_REVIEWER: yes — sole finding addressed
NEXT: ready for re-review
```

## Reviewer Verdict (round 2)

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported; same-model gateway — isolation unsatisfiable on this host)
VERIFICATION_RERUN:
  command: ./node_modules/.bin/vitest run tests/core/userMemory.test.js tests/core/memoryV2.test.js tests/core/memoryMigration.test.js
  result: 24 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — RED_OUTPUT now present with real pasted failing output: isolated pre-impl tree (`git archive 6eb42e31` → /tmp/t005-pre), vitest suite failure "Failed to load url ../../src/core/memory/userMemory.js … Does the file exist?", 1 failed suite / 0 tests collected. Genuine RED evidence for a new-module task.
FINDINGS:
  critical: none
  important: none — round-1 finding (missing RED_OUTPUT) resolved with real output
  minor: none new
NEXT_STATUS_FOR_INDEX: approved
NOTES: executor model unverified — human, please confirm before merge (same-model gateway). Fix commit d18e58d1 touched only task docs; `git status` clean for src/ + tests/ — no new diff, code stands as previously verified correct.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all model tiers to devin/swe-2 on this host — no opus/unic-smart lane exists, so the reviewer-tier contract is unsatisfiable. Approved by the operator for cycle C46 (same authorization as the PLAN.md override).
