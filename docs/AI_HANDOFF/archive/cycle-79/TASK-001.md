# TASK-001 — memory: no-op restore wipes v2 store + promote drops valid_until (C79-01/18, ST-003)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-018, ST-001, ST-003
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Stop a fully-deduped `restore` from wiping the entire v2 store (the no-op branch returns a top-level `records: []` that forces a `writeRecordStore` of an empty array — bypassing tombstones, unrecoverable), and stop `ukit memory v2 promote` leaving an episode's `valid_until` on a promoted project_rule (silent expiry ~90d later). Repin stale D8 audit expectation to the post-fix no-op contract.

## Target Files

- `src/core/memory/mutateMemory.js:296-298` — no-op restore branch returns `{ result }` WITHOUT `records` key so `mutateRecordStore` skips the write (its own comment already says skip-write).
- `src/cli/commands/memory.js:188-200` — promote patch adds `valid_until: null`.

Repinned test files are listed under `## Test Files` (they are targets of the repin, not source edits): `tests/audit/memory.test.js` (ST-003) and `tests/core/memoryLoaderStates.test.js` (ST-001).

## Progress

- 2026-09-25T22:22:00+07:00 · milestone: GREEN+verify — promote valid_until, restore tests, stale repins · last-green: 84/89 pass (5 pre-existing baseline failures in runMemory v1 search/recall, unrelated) · files: src/cli/commands/memory.js, tests/core/mutateMemory.test.js, tests/cli/memoryCommand.test.js, tests/audit/memory.test.js, tests/core/memoryLoaderStates.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | restore with new unique records | `{status:'ok', added:N}`, records persisted | tmp store + incoming records |
| 2 | regression | fully-deduped restore re-run | records.json byte-identical, generation unbumped, all existing records still present | v2 store with 3 records; restore same 3 |
| 3 | edge (boundary) | restore where SOME dedupe, some new | only new records appended; existing bytes for unchanged region unaffected | 2 dup + 1 new incoming |
| 4 | regression | promote episode with valid_until → project_rule | promoted record has `valid_until: null`, type `project_rule` | episode record with valid_until = now+90d |
| 5 | edge (stale repin) | D8 marker-less re-run on fully merged corpus | `migrated >= 0` AND sentinel + legacy records survive | audit/memory D8 fixture |

## Test Files

- `tests/core/mutateMemory.test.js` — cases 1-3 (file exists).
- `tests/cli/memoryCommand.test.js` — case 4 (file exists).
- `tests/audit/memory.test.js` — case 5 repin (D8 describe block, file exists).
- `tests/core/memoryLoaderStates.test.js` — ST-001 `toMatchObject` + generation repin (file exists).

## Verification Commands

```bash
yarn vitest run tests/core/mutateMemory.test.js tests/cli/memoryCommand.test.js tests/audit/memory.test.js tests/core/memoryLoaderStates.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Fully-deduped restore leaves the store byte-identical (no generation bump, zero record loss).
- [ ] Promoted project_rule carries `valid_until: null`.
- [ ] D8 + loader-states stale tests repinned and green.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `mutateMemory` restore no-op returns `{result}` only — `mutateRecordStore`'s `mutation.records !== undefined` contract preserved; promote patch now sets `valid_until` (already in `PATCHABLE_FIELDS`).

---

## Discussion

(chưa có comment)

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:Exec001-3
- Status: PASS

### Notes

- FR-001 (no-op restore wipe) was already landed on main by a prior wave-1 commit
  (`52206ba8`): `mutateMemory.js:296-298` returns `{ result: { added: 0, records: [] } }`
  with NO top-level `records` key, so `mutateRecordStore` skips the write. Verified by
  the new byte-identical regression test; no further source edit needed there.
- FR-018 implemented: promote patch now sets `valid_until: null`
  (`src/cli/commands/memory.js:200`) so an episode's ~90d TTL cannot follow it into
  `project_rule`.
- ST-003 repinned: D8 `migrated` expectation `>0` → `>=0` (fully-merged re-run is a
  legitimate no-op post-FR-001).
- ST-001 repinned: loader `toEqual` → `toMatchObject` + explicit `generation >= 0`
  checks (`generation`/`generation ?? 0` is a legitimate additive field).

### RED_OUTPUT

New tests written first; `valid_until` case fails pre-fix (episodic TTL leaks
into the promoted rule). The repinned stale tests were also red pre-change:

```
 FAIL  tests/cli/memoryCommand.test.js > memory v2 promote > promoting an
 episode clears its valid_until — the rule must not silently expire
AssertionError: expected 1798125636899 to be null

- Expected:
null
+ Received:
1798125636899
 ❯ tests/cli/memoryCommand.test.js:967:34
   expect(promoted.valid_until).toBeNull();

 FAIL  tests/audit/memory.test.js > D8: runMigration merges into an existing
 v2 store > records added after a marker-less re-run survive
AssertionError: expected 0 to be greater than 0

 FAIL  tests/core/memoryLoaderStates.test.js > case 2 ENOENT → state missing
AssertionError: expected { state: 'missing', records: [], …(1) } to deeply
equal { state: 'missing', records: [] }
+   "generation": 0,

 FAIL  tests/core/memoryLoaderStates.test.js > case 3 malformed JSON → corrupt
 FAIL  tests/core/memoryLoaderStates.test.js > case 4 zero usable → empty
 FAIL  tests/core/memoryLoaderStates.test.js > case 5 enabled:false → disabled
 (all four: received object carries additive "generation": 0)
```

The three new restore tests passed on first run because the FR-001 no-op fix
was already on main (see Notes) — they now pin the skip-write contract.

### Verification Output

```
$ ../../node_modules/.bin/vitest run tests/core/mutateMemory.test.js \
    tests/cli/memoryCommand.test.js tests/audit/memory.test.js \
    tests/core/memoryLoaderStates.test.js

 Test Files  1 failed | 3 passed (4)
      Tests  5 failed | 84 passed (89)
```

All 5 remaining failures are in `runMemory` v1 search/recall paths
(`searches memory by content`, `recalls a compact previous-context block`,
`compacts long memory recall snippets`, `shows convention count`,
`v2 list prints migrated records`) — pre-existing baseline defects, identical
before this change, unrelated to TASK-001's target files/§Test Cases. All
§Test Cases pass: restore added=N, byte-identical re-run, partial dedupe,
promote `valid_until: null`, D8 `migrated >= 0` + sentinel survival.

Milestone commit on `handoff/task-001`: `0044b783`.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/core/mutateMemory.test.js tests/cli/memoryCommand.test.js tests/audit/memory.test.js tests/core/memoryLoaderStates.test.js
  result: 84 pass / 5 fail — all 5 fails are `runMemory` v1 search/recall paths, confirmed identical at base 3030b5e (54 tests, same 5 fail); zero TASK-001 regressions, all §4 cases green
TEST_PLAN_COVERAGE: all-followed — cases 1-3 in tests/core/mutateMemory.test.js (added=N, byte-identical no-op re-run, partial dedupe), case 4 in tests/cli/memoryCommand.test.js (promoted record `valid_until` toBeNull), case 5 repin in tests/audit/memory.test.js (migrated >= 0 + sentinel/legacy survival asserted)
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - tests/core/memoryLoaderStates.test.js:77,93,113 — `detailed.generation ?? 0` tolerates absent generation even though `readRecordStore` guarantees `generation` for missing/corrupt/empty states (recordStore.js:51-71); inconsistent with the `viaLoader.generation` direct assertions and weaker than the stated "assert the field explicitly" intent. `?? 0` is only justified for the `disabled` short-circuit (storeV2.js:74 omits the field).
NOTES: FR-001 no-op restore was already on main before the plan commit (mutateMemory.js:296-299 returns `{ result }` without `records`; mutateRecordStore skips the write when `mutation.records === undefined`, recordStore.js:175) — new tests pin that contract. FR-018 promote fix verified: `valid_until` ∈ PATCHABLE_FIELDS and `applyRecordPatch` uses hasOwnProperty, so null applies (recordStore.js:117-125). Model-match override applied per standing C52 guard.
NEXT_STATUS_FOR_INDEX: approved_minor

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
