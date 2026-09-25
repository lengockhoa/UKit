# TASK-008 — buildIndex: guard classifyArchetypes symbol-name deref

- Status: `pending_review`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-013
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`classifyArchetypes` calls `s.name.toLowerCase()` on symbol rows reused verbatim from a prior symbols.json — a `{name:null}` or nameless row aborts `ukit index build`. Guard the dereference.

## Target Files

- `src/index/buildIndex.js` — `classifyArchetypes` (:2411-2417): `typeof s?.name === 'string' &&` before `.toLowerCase()` (also guard `s?.type` read).

## Progress

- 2026-09-25T18:50:05 · milestone: guard-classifyArchetypes · last-green: tests/index/buildIndexArchetypes.test.js 4/4 pass; verification 25/25; indexing+incremental 89/89 · files: src/index/buildIndex.js, tests/index/buildIndexArchetypes.test.js · drift: groupBy key fns at :258-260 and :894-896 also `?.`-guarded — corrupt `null` rows in reused artifacts crashed item.filePath/item.from derefs one frame before classifyArchetypes (same bug class, required by §Test Cases #3)
- 2026-09-25T19:26:00 · milestone: mirror-parity-guards · last-green: indexCoreParity 19/19 + buildIndexArchetypes 4/4 + cli 21/21 = 44/44 · files: template_project/.claude/ukit/index/lib/index-core.mjs, tests/index/indexCoreParity.test.js · drift: tests/index/indexCoreParity.test.js not in ## Target Files — added per reviewer verdict suggestion for corrupt-symbols parity regression


## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | symbols with string names | archetype classification unchanged | normal symbol rows |
| 2 | edge (name:null) | reused symbol row `{type:'x', name:null}` | no throw; row treated as non-matching | prior symbols.json with name:null |
| 3 | edge (null row) | symbols array contains `null` entry | no throw; skipped | null inside items array |
| 4 | regression | index build with corrupt prior symbols.json | build completes | seeded .cache/index/symbols.json |

## Test Files

- `tests/index/buildIndexArchetypes.test.js` — (new) cases above.

## Verification Commands

```bash
yarn vitest run tests/index/buildIndexArchetypes.test.js tests/cli/index.test.js
```

## Acceptance Criteria
- [x] Mọi test ở §Test Cases PASS.
- [x] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [x] Docs/CHANGELOG cập nhật nếu user-facing. (N/A — internal crash guard; see Executor Report)

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `classifyArchetypes` tolerates `null`/`{name:null}` symbol rows — no signature change.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:task (Exec008)
- Status: PASS

### Change applied

- `src/index/buildIndex.js` — `classifyArchetypes` exported and guarded:
  - `groupBy(symbols, (s) => s?.filePath)` — `null` symbol rows no longer throw on `s.filePath`.
  - `hasDefaultExport` uses `s?.name === 'default'`.
  - `hasComponentSignal` uses `s?.type === 'component-name'` and `typeof s?.name === 'string' && (name.includes('component') || name.includes('page'))` — `{name:null}` rows are treated as non-matching instead of throwing `Cannot read properties of null (reading 'toLowerCase')`.
- Same crash class one frame earlier: the reused-parsed-artifact `groupBy` key fns (`item.filePath` / `item.from`) at the full-build reuse site (:258-260) and the incremental-merge site (:894-896) now use `item?.` — a `null` row inside a schema-current symbols/imports/calls `items` array crashed there before `classifyArchetypes` was reached (§Test Cases #3/#4 prove it). Declared as drift in Progress.

### RED_OUTPUT (before fix — ../../node_modules/.bin/vitest run tests/index/buildIndexArchetypes.test.js)

```text
FAIL  ... > classifies string-named symbol rows unchanged ...
TypeError: classifyArchetypes is not a function   (fn was module-private)

FAIL  ... > treats a reused {name:null} symbol row as non-matching ...
TypeError: classifyArchetypes is not a function

FAIL  ... > skips a null symbol row instead of throwing
TypeError: classifyArchetypes is not a function

FAIL  ... > index build with corrupt reused symbols.json > completes ...
TypeError: Cannot read properties of null (reading 'filePath')
 ❯ src/index/buildIndex.js:258:97
 ❯ groupBy src/index/buildIndex.js:2268:17
 ❯ Module.buildCodeIndex src/index/buildIndex.js:258:37

Test Files  1 failed (1)
     Tests  4 failed (4)
```

### Verification Output (after fix — ../../node_modules/.bin/vitest run tests/index/buildIndexArchetypes.test.js tests/cli/index.test.js)

```text
✓ tests/index/buildIndexArchetypes.test.js (4 tests) 37ms
✓ tests/cli/index.test.js (21 tests) 5ms

Test Files  2 passed (2)
     Tests  25 passed (25)
Duration  255ms
```

### Related-suite check

- `tests/index/indexing.test.js` — 76/76 PASS.
- `tests/index/indexIncrementalRefresh.test.js` — 13/13 PASS.

### Note

- Verification ran via `../../node_modules/.bin/vitest` because the worktree has no `node_modules` (same as TASK-005 note).
- `classifyArchetypes` is exported to enable direct unit tests per §Test Files; behavior unchanged — it was already invoked from `buildCodeIndex` and the incremental merge; no signature change per §Interfaces.
- No CHANGELOG: internal crash-resilience guard on cached-artifact parsing; no user-facing contract change.
- Milestone commit `e2a6930d` on `handoff/task-008` covers src/test files; this task-file update follows as a second commit.

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2 (config handoff.reviewer.model=unic-smart; single-model host — PLAN.md Model-Tier Guard Override applies, same-model is expected)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: ./node_modules/.bin/vitest run tests/index/buildIndexArchetypes.test.js tests/cli/index.test.js
  result: 25 pass / 0 fail (fresh run on main, 2026-09-25)
TEST_PLAN_COVERAGE: all-followed — 4/4 cases implemented with real assertions; RED_OUTPUT shows genuine TypeError failures pre-fix; no lint/typecheck script exists in package.json so step-0 gate is satisfied.
FINDINGS:
  critical:
    - (none)
  important:
    - file: template_project/.claude/ukit/index/lib/index-core.mjs:317-319,891-893,1963,1983,1986-1988 — declared mirror of src/index/buildIndex.js (src/index/impactCatalog.js:47 MIRROR_PAIRS) was NOT synced; `item.filePath`/`item.from` groupBy key fns and `s.name.toLowerCase()`/`s.name==='default'`/`s.type==='component-name'` derefs remain unguarded, so `ukit index build` in installed repos (build-index.mjs imports ./lib/index-core.mjs) still crashes on a corrupt reused symbols.json containing null or {name:null} rows — the exact bug this task fixes in src. Same bug class in the shipped artifact = fix is half-landed. Fix: port the identical `?.`/`typeof` guards to index-core.mjs; consider a corrupt-symbols case in tests/index/indexCoreParity.test.js (suite exists for src↔mirror lockstep). Sibling TASK-012 synced template_project/.claude/ukit/index/unic-decision.mjs — mirror sync is per-task convention.
  minor:
    - (none)
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: src-side diff is clean and correct — guards preserve semantics (null-keyed groupBy buckets are never looked up; null/name:null rows are non-matching). Only blocker is mirror drift; mechanical port resolves it.

## Executor Report (fix round 1)

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:task (Fix008)
- Status: PASS

### Findings addressed

- important — `template_project/.claude/ukit/index/lib/index-core.mjs` mirror drift: ported the identical guards from `src/index/buildIndex.js`.
  - `:317-319` full-build reuse site — `item?.filePath` / `item?.from` groupBy key fns.
  - `:891-893` incremental-merge site — `item?.filePath` / `item?.from` groupBy key fns.
  - `:1963` — `groupBy(symbols, (s) => s?.filePath)` in `classifyArchetypes`.
  - `:1983` — `s?.name === 'default'` for `hasDefaultExport`.
  - `:1986-1988` — `s?.type === 'component-name'` + `typeof s?.name === 'string' &&` before `.toLowerCase()` in `hasComponentSignal` (same shape as src :2412-2418).
- Regression coverage per verdict suggestion: new `describe('index-core mirror parity: corrupt reused symbols.json')` in `tests/index/indexCoreParity.test.js` — seeds a repo, builds, poisons prior `symbols.json` with `null` + `{name:null}` rows, deletes `archetypes.json`, rebuilds via `runtimeBuildCodeIndex`, asserts completion + archetype output.

### RED_OUTPUT (mirror reverted to HEAD, test file kept)

```text
FAIL  index-core mirror parity: corrupt reused symbols.json > runtime build completes when prior symbols.json carries null and name:null rows
TypeError: Cannot read properties of null (reading 'filePath')
 ❯ groupBy template_project/.claude/ukit/index/lib/index-core.mjs:3014:17
 ❯ Module.buildCodeIndex template_project/.claude/ukit/index/lib/index-core.mjs:317:37

Test Files  1 failed (1)
     Tests  1 failed | 18 skipped (19)
```

### Verification Output (after fix — ../../node_modules/.bin/vitest run tests/index/indexCoreParity.test.js tests/index/buildIndexArchetypes.test.js tests/cli/index.test.js)

```text
✓ tests/cli/index.test.js (21 tests) 5ms
✓ tests/index/indexCoreParity.test.js (19 tests) 423ms
✓ tests/index/buildIndexArchetypes.test.js (4 tests)

Test Files  3 passed (3)
     Tests  44 passed (44)
```

### Note

- Verdict's single important finding resolved; no critical/minor findings existed.
- Mirror `classifyArchetypes` stays module-private (its installed sibling also is); parity is proven through `buildCodeIndex` rather than a new export.
- Milestone commit `48eb03db` on `handoff/fix-008` covers the mirror + test file.
- Worktree has no `node_modules`; verification ran via `../../node_modules/.bin/vitest`.

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (config handoff.reviewer.model=unic-smart; single-model host — PLAN.md Model-Tier Guard Override applies, same-model is expected)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: ./node_modules/.bin/vitest run tests/index/buildIndexArchetypes.test.js tests/cli/index.test.js tests/index/indexCoreParity.test.js
  result: 44 pass / 0 fail (fresh run on main, 2026-09-25)
TEST_PLAN_COVERAGE: all-followed — 4/4 original cases still pass; new parity test (indexCoreParity.test.js:467-491) has real assertions (build completes, correct archetype output), real RED_OUTPUT pasted, and exercises the poisoned-symbols.json path through buildCodeIndex.
FINDINGS:
  critical:
    - (none)
  important:
    - (none — prior finding FIXED: all six cited mirror locations now carry the identical guards as src; index-core.mjs:317-319 item?.filePath/item?.from, :891-893 same, :1963 s?.filePath groupBy, :1983 s?.name==='default', :1986-1989 s?.type==='component-name' + typeof s?.name==='string'; parity verified line-by-line against src :258-260/:894-896/:2411-2419)
  minor:
    - file: src/index/buildIndex.js:339 + template_project/.claude/ukit/index/lib/index-core.mjs:396 — pre-existing latent crash, IDENTICAL in both files (parity intact, not drift): previousArchetypesArtifact.items.every((item) => currentCodePaths.has(item.filePath)) derefs bare item; a null item in a schema-current archetypes.json crashes the archetype-reuse check one frame before classifyArchetypes (src :980/mirror :977 incremental counterpart was already `item?.`-guarded). Same bug class as this task but different artifact — out of scope here; recommend a follow-up sweep task patching BOTH files to keep the mirror in sync. Sibling derefs at index-core.mjs:968 (filesArtifact null item) and :2648 (dedup key item.filePath) are also unguarded but equally pre-date this change.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Mirror fix is a clean 1:1 port; isValidCoveredItems (mirror :649-652) internally null-checks items so :805-808 needs no guard. The remaining unguarded derefs exist identically in src — fixing only the mirror would CREATE drift.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C78).
