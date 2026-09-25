# TASK-007 — index query lane: null-row + non-array-items guards (queryIndex, relatedTests, triageBug)

- Status: `pending_review`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-010, FR-011, FR-012
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

One crash surface, one task: `.cache/index/*.json` artifacts containing null rows or non-array `items` currently crash `ukit index query|context|triage`. Add `safeItems`/`ensureArtifact` filtering in queryIndex, null-row filtering in relatedTests analog loop, and items-shape normalization in relatedTests.readArtifact so triage survives shape-corrupt artifacts.

## Target Files

- `src/index/queryIndex.js` — add `safeItems(artifact)` = `(artifact?.items ?? []).filter(e => e && typeof e === 'object')`; apply at :57 hot loop, :229, :266-283, :608-610 (queryAnalog); fold `.filter(Boolean)` into `ensureArtifact`.
- `src/index/relatedTests.js` — `readArtifact` normalize non-array `items`→`[]` (mirror queryIndex ensureArtifact); :171-176 analog loop filter `a && typeof a.filePath === 'string'` before slice(0,3).
- `src/bug/triageBug.js` — confirm :34 await now safe; add narrow try/catch→empty-lookups only if normalization can't cover it (prefer normalization).


## Progress
- 2026-09-25T18:50:45+07:00 · milestone: null-row + non-array-items guards in index query lane · last-green: 29/29 verification suite + 241 related regression tests pass · files: src/index/queryIndex.js, src/index/relatedTests.js, src/bug/triageBug.js, tests/index/queryIndexRobustness.test.js, tests/index/relatedTestsRobustness.test.js, src/index/resolveContext.js · drift: src/index/resolveContext.js guarded — same `analog.filePath` null-row crash on the `ukit index context` surface; unclaimed by any sibling task
- 2026-09-25T19:24:47+07:00 · milestone: fix-round-1 non-array analogs/relations field coercion · last-green: 32/32 verification suite + 428 index/bug regression tests pass · files: src/index/relatedTests.js, src/index/resolveContext.js, src/bug/triageBug.js, tests/index/relatedTestsRobustness.test.js · drift: none
- 2026-09-25T19:56:02+07:00 · milestone: fix-round-2 queryAnalog/styles guards + shipped-mirror parity · last-green: 56/56 verification suite + 435 index/bug/context regression tests pass · files: src/index/queryIndex.js, src/index/relatedTests.js, src/index/resolveContext.js, template_project/.claude/ukit/index/lib/index-core.mjs, tests/index/queryIndexRobustness.test.js, tests/index/indexCoreParity.test.js, docs/AI_HANDOFF/tasks/TASK-007.md · drift: mirror index-core.mjs + indexCoreParity.test.js — reviewer flagged shipped mirror retained every unguarded site (TASK-008 precedent); mirror also restored TRIVIAL_SIGNALS, a pre-existing missing const that crashed `ukit index context` at HEAD

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | well-formed artifacts, query works | normal ranked results | tmp .cache/index with valid artifacts |
| 2 | edge (null row) | files.json items has `null` | query succeeds, null skipped | seeded files.json with null entry |
| 3 | edge (non-array items) | analogs.json `items:"corrupted"` | triage/query resolves with empty lookups | hand-written corrupt artifact |
| 4 | regression (null in analogs) | analogs.json null row → inferRelatedTestsFromArtifacts | no TypeError, row skipped | null row in analogs items |
| 5 | regression (cached promise) | after a failed load, subsequent queries work | no permanent brick; fresh load succeeds | simulate cache rejection then fix artifact |

## Test Files

- `tests/index/queryIndexRobustness.test.js` — (new) cases 1-3, 5.
- `tests/index/relatedTestsRobustness.test.js` — (new) case 4 + non-array items for relatedTests loader.

## Verification Commands

```bash
yarn vitest run tests/index/queryIndexRobustness.test.js tests/index/relatedTestsRobustness.test.js tests/cli/index.test.js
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
- Produces: `safeItems(artifact)` internal helper (not exported unless existing style requires); `readArtifact` in relatedTests returns `{…, items: []}` on shape-corrupt JSON; `loadRelatedTestArtifacts` never rejects on artifact shape.

---

## Discussion


- Exec007 (2026-09-25): two implementation decisions beyond the literal spec text —
  (a) `safeItems` carries an `Array.isArray(artifact.items)` guard even though the spec
  formula omits it; without it a non-array `items` (e.g. `"corrupted"`) throws inside
  `.filter` instead of degrading, which would defeat the FR-010 purpose.
  (b) `src/index/resolveContext.js:164` received the same analog-row guard — identical
  `analog.filePath` null-row crash on the named `ukit index context` surface, and the
  file is unclaimed by any sibling task (verified against all task Target Files).

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Exec007 (feature-implementer)
SUMMARY: Introduced `safeItems(artifact)` in src/index/queryIndex.js and applied it at every `.items` consumer (hot loop, bundle loaders, queryAnalog, getFileOutline); hardened `ensureArtifact` to drop non-object rows and coerce non-array `items` to `[]`. Mirrored the same `ensureArtifact`/`safeItems` normalization into src/index/relatedTests.js `readArtifact` + `buildRelatedTestLookups`, filtered analog rows before `.filePath` deref in `inferRelatedTestsFromArtifacts`, `triageBug` analogFiles, and `resolveContext` analog loop.
TEST_PLAN_FOLLOWED: task §4 — cases 1-3,5 in queryIndexRobustness.test.js; case 4 + non-array/lookup variants in relatedTestsRobustness.test.js
FILES_CHANGED:
  - src/index/queryIndex.js: added safeItems helper; applied at :68 hot loop, :175 outline rows, :240/:243 search bundle, :277-294 support bundle, :621 queryAnalog; ensureArtifact now drops non-object rows and coerces non-array items to []
  - src/index/relatedTests.js: added ensureArtifact/safeItems; readArtifact normalizes parsed JSON; buildRelatedTestLookups uses safeItems (CLI-5); :171-173 analog loop filters a && typeof a.filePath === 'string' before slice(0,3)
  - src/bug/triageBug.js: :52-56 analogFiles filters non-object rows before filePath map (:34 await confirmed safe via normalization — no try/catch needed)
  - src/index/resolveContext.js: :164-166 analog loop guarded (same R8 crash class on `ukit index context`; file unclaimed by any sibling task — recorded as drift in Progress)
  - tests/index/queryIndexRobustness.test.js: new (cases 1-3,5)
  - tests/index/relatedTestsRobustness.test.js: new (case 4 + lookup/non-array variants)
TESTS_ADDED:
  - tests/index/queryIndexRobustness.test.js: returns ranked results for well-formed artifacts; skips null rows in files.json; survives non-array items in analogs/relations during triage; recovers after failed artifact load
  - tests/index/relatedTestsRobustness.test.js: skips null analog rows in analogs entry; skips null item rows in lookups; normalizes non-array items; buildRelatedTestLookups tolerates raw artifacts with null rows
RED_OUTPUT: |
  FAIL queryIndexRobustness > skips null rows in files.json — TypeError: Cannot read properties of null (reading 'filePath')
  FAIL queryIndexRobustness > survives non-array items — TypeError: (analogsArtifact.items ?? []).map is not a function
  FAIL relatedTestsRobustness > skips null analog rows — TypeError: Cannot read properties of null (reading 'filePath')
  FAIL relatedTestsRobustness > skips null item rows — TypeError: Cannot read properties of null (reading 'filePath')
  FAIL relatedTestsRobustness > normalizes non-array items — TypeError: (analogsArtifact.items ?? []).map is not a function
  FAIL relatedTestsRobustness > buildRelatedTestLookups tolerates raw artifacts — TypeError: Cannot read properties of null (reading 'filePath')
  (6 failed / 2 passed before fix)
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/index/queryIndexRobustness.test.js tests/index/relatedTestsRobustness.test.js tests/cli/index.test.js
  result: 29 pass / 0 fail
  output_excerpt: |
    Test Files  3 passed (3)
         Tests  29 passed (29)
  regression: ../../node_modules/.bin/vitest run tests/index/indexing.test.js tests/index/impactContext.test.js tests/index/indexCoreParity.test.js tests/index/symbolOutline.test.js tests/index/taskRouting.test.js tests/index/verificationPlan.test.js tests/cli/indexTools.test.js tests/context — 260 pass / 0 fail
ISSUES: none — readArtifact in relatedTests already never rejects (degrades to {items:[]}), so loadRelatedTestArtifacts cannot brick the lookup cache; triageBug needed no try/catch.
HANDOFF_TO_REVIEWER: yes — Status set to pending_review in this task file; INDEX.md left untouched per executor contract
NEXT: ready for review

---

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2 (single-model host — PLAN.md Model-Tier Guard Override applied; same-model expected, not a refusal ground)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: ./node_modules/.bin/vitest run tests/index/queryIndexRobustness.test.js tests/index/relatedTestsRobustness.test.js tests/cli/index.test.js
  result: 29 pass / 0 fail — fresh PASS on main (regression suite also re-run: 260/260)
TEST_PLAN_COVERAGE: all-followed — cases 1-3,5 in queryIndexRobustness; case 4 + variants in relatedTestsRobustness; all have real expect() assertions; RED_OUTPUT contains real TypeError stacks
FINDINGS:
  critical: (none)
  important:
    - file: src/index/relatedTests.js:171, src/index/resolveContext.js:164, src/bug/triageBug.js:54 — all three guards call `.filter(...)` directly on a map value that is only guarded by `?? []`. When a valid item row carries a non-array `analogs` field (e.g. `analogs: "corrupted"` — a string is truthy, so `?? []` does not fire) the fixed code throws `TypeError: (…) .filter is not a function` — reproduced on main via buildRelatedTestLookups + inferRelatedTestsFromArtifacts. This is a *regression*: the pre-change `.slice(0,3)` survives strings (String.prototype.slice), so shape corruption that did NOT crash triage/context before now crashes it. Also `buildRelatedTestLookups` (relatedTests.js:126) stores `item.analogs ?? []` verbatim into analogsMap, pushing the corrupt value downstream. Correct shape: coerce with `Array.isArray(value) ? value : []` at the map-build site (fixes all three consumers at once) or add `Array.isArray` before `.filter` at each consumer; add a test with `analogs: "corrupted"` inside an item row.
  minor:
    - file: src/bug/triageBug.js:54-56 — filter accepts `typeof analog === 'object'` then maps `a.filePath`; an object row lacking filePath emits `undefined` into report.analogFiles, unlike the `typeof analogRow.filePath === 'string'` guards at relatedTests.js:171 / resolveContext.js:164. Align the predicate.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: Verification and tests are solid; the single blocker is the non-array `analogs` field shape that slips past `?? []` and turns a previously non-crashing corruption into a TypeError on all three consumer paths.

## Executor Report (fix round 1)

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Fix007 (feature-implementer)
SUMMARY: Addressed the important + minor findings — `buildRelatedTestLookups` now coerces `item.analogs` via `safeArray` (Array.isArray) and normalizes `item.relations` array fields via `normalizeRelations`, so all three consumer sites (relatedTests.js analog loop, resolveContext.js, triageBug.js) receive arrays and can never hit `.filter is not a function`. Consumers additionally guard with `safeArray`/`Array.isArray` for foreign maps; triageBug predicate aligned to `typeof analog.filePath === 'string'`.
RED_OUTPUT: |
  FAIL relatedTestsRobustness > coerces a non-array analogs field — TypeError (analogs loop slice/filter) at src/index/relatedTests.js:153
  FAIL relatedTestsRobustness > normalizes non-array relations fields — TypeError: (relations[key] ?? []).slice is not a function / for..of non-iterable
  FAIL relatedTestsRobustness > foreign analogsMap with non-array values — TypeError: (analogsMap.get(...) ?? []).filter is not a function at src/index/relatedTests.js:172
  (3 failed / 4 passed before fix)
FILES_CHANGED:
  - src/index/relatedTests.js: added safeArray + normalizeRelations helpers; buildRelatedTestLookups coerces analogs→array and normalizes relations.tests/siblings/relation-type fields to arrays; inferRelatedTestsFromArtifacts wraps relations lookup in normalizeRelations and siblings/analogs/relation loops in safeArray; addTestsFromSource wraps tests in safeArray
  - src/index/resolveContext.js: :163-164 analogsMap.get(primary) coerced via Array.isArray before filter/slice
  - src/bug/triageBug.js: :52-55 analogsMap value coerced via Array.isArray; predicate aligned to `typeof analog.filePath === 'string'`
  - tests/index/relatedTestsRobustness.test.js: +3 regression tests (non-array analogs field via artifacts, non-array relations fields via artifacts, foreign analogsMap non-array value)
TESTS_ADDED:
  - tests/index/relatedTestsRobustness.test.js: coerces a non-array analogs field on a valid item row instead of throwing; normalizes non-array relations fields so consumers never throw; inferRelatedTestsFromArtifacts tolerates a foreign analogsMap with non-array values
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/index/relatedTestsRobustness.test.js tests/index/queryIndexRobustness.test.js tests/cli/index.test.js
  result: 32 pass / 0 fail
  output_excerpt: |
    Test Files  3 passed (3)
         Tests  32 passed (32)
  regression: ../../node_modules/.bin/vitest run tests/index tests/cli/indexTools.test.js tests/context tests/bug — 27 files, 428 pass / 0 fail
ISSUES: none
NEXT: ready for re-review (changes_requested → pending_review)

## Reviewer Verdict (fix round 1)

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2 (single-model host — PLAN.md Model-Tier Guard Override applied; same-model expected, not a refusal ground)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: ./node_modules/.bin/vitest run tests/index/relatedTestsRobustness.test.js tests/index/queryIndexRobustness.test.js tests/cli/index.test.js
  result: 32 pass / 0 fail — fresh PASS on main; wider regression tests/index + tests/cli/index + tests/bug + tests/context = 436 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — +3 new regression tests have real expect() assertions; RED_OUTPUT shows real TypeError stacks
PRIOR_FINDINGS:
  important (non-array analogs field regression): FIXED — safeArray coercion at relatedTests.js:127 + Array.isArray guards at relatedTests.js:175, resolveContext.js:164, triageBug.js:53
  minor (triageBug predicate): FIXED — typeof analog.filePath === 'string' at triageBug.js:54
FINDINGS:
  critical: (none)
  important:
    - file: src/index/queryIndex.js:625 — `entry.analogs?.slice(0, limit)` still throws `TypeError: entry.analogs?.slice is not a function` when a valid item row carries truthy non-array `analogs` (reproduced on main: analogs.json `{items:[{filePath:'src/a.js',analogs:42}]}` → queryAnalog crashes). Same defect class as the round-1 finding; this consumer was never coerced. Fix: `Array.isArray(entry.analogs) ? entry.analogs.slice(0, limit) : []` before freezeAnalogResults (freezeAnalogResults at :679 would also throw on a string — `.map` missing).
    - file: src/index/resolveContext.js:110 — `for (const stylePath of rels.styles ?? [])` iterates unnormalized `styles`; `styles` is a real emitted relations key (buildIndex.js:2496) but is NOT in normalizeRelations' key list (relatedTests.js:259 covers tests/siblings/components/composables/services/stores/utils only). `relations.styles: 42` → `TypeError: 42 is not iterable` on `ukit index context` (reproduced on main). Fix: add 'styles' to normalizeRelations' key list and/or wrap `rels.styles` in safeArray at the consumer.
    - file: template_project/.claude/ukit/index/lib/index-core.mjs:1504,1699,1744,1841 — the shipped mirror (the code `ukit index query|context|triage` actually executes in installed repos; .claude/ukit/index/*.mjs wrappers import ./lib/index-core.mjs) retains every old unguarded site: `(analogsArtifact.items ?? []).map` at :1699, `analogsMap.get(primary) ?? []` at :1504, `(analogsMap.get(candidateFile) ?? []).slice(0,3)` at :1744, `(relatedArtifacts?.analogsMap.get(top.filePath) ?? []).slice(0,2)` at :1841, plus `rels.styles ?? []` at :1455. TASK-008's approved verdict already established "same bug class in the shipped artifact = fix is half-landed" precedent and fixed its own mirror sites; this task's crash surfaces stay live in production. Fix: port the same safeItems/safeArray/normalizeRelations guards to index-core.mjs (or record an explicit out-of-scope drift note that schedules a mirror-parity task).
  minor: (none)
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: Round-1 fixes are correct for what they cover, but the same non-array-field defect survives on three additional paths — two in src (queryAnalog, styles) and the entire shipped mirror lane. Repro scripts are one-liners above; all three fixes are small Array.isArray/safeArray coercions.

## Executor Report (fix round 2)

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Fix007r2 (fix round 2)
SUMMARY: Addressed all three important findings. src: `entry.analogs` coerced via Array.isArray in queryAnalog (queryIndex.js:625-629); `rels.tests`/`rels.styles` guarded via Array.isArray in resolveContext (:106,:112) and 'styles' added to normalizeRelations' key list (relatedTests.js:259). Shipped mirror index-core.mjs ported end-to-end: safeItems + null-row filtering ensureArtifact, safeArray + normalizeRelations (incl. 'styles'), guarded analogsMap/relationsMap build + all consumer sites (resolveContext styles/tests/analog loops, inferRelatedTestsFromArtifacts, triageBug analogFiles, bundle loaders, queryAnalog). Also restored mirror's missing TRIVIAL_SIGNALS const — a pre-existing crash on every `ukit index context` call at HEAD, blocking verification of the styles fix.
RED_OUTPUT: |
  FAIL (repro on pre-fix src via stash): queryAnalog({filePath:'src/a.js'}) on analogs.json {items:[{filePath:'src/a.js',analogs:42}]}
    → TypeError: entry.analogs?.slice is not a function
  FAIL (repro on pre-fix src via stash): resolveContext({targetFile:'src/b.js'}) on relations.json {items:[{filePath:'src/b.js',relations:{styles:42,tests:[]}}]}
    → TypeError: number 42 is not iterable (cannot read property Symbol(Symbol.iterator))
  (both confirmed throwing on the pre-fix tree, then passing after the fix; mirror repro blocked by pre-existing TRIVIAL_SIGNALS ReferenceError until that const was restored)
FILES_CHANGED:
  - src/index/queryIndex.js: queryAnalog coerces entry.analogs via Array.isArray before slice/freezeAnalogResults
  - src/index/resolveContext.js: rels.tests + rels.styles iterated via Array.isArray coercion
  - src/index/relatedTests.js: 'styles' added to normalizeRelations' coerced key list (reviewer-suggested; parity with mirror)
  - template_project/.claude/ukit/index/lib/index-core.mjs: ported full round-0/1/2 guard set — safeItems, safeArray, normalizeRelations (incl. styles), null-row-filtering ensureArtifact, safeItems at all .items consumers, Array.isArray at analogsMap/rels consumer sites, triageBug analogFiles predicate; restored missing TRIVIAL_SIGNALS const
  - tests/index/queryIndexRobustness.test.js: +2 regression tests (queryAnalog non-array analogs field; resolveContext non-array relations.styles incl. string case)
  - tests/index/indexCoreParity.test.js: +3 parity tests (runtime queryAnalog non-array analogs; runtime resolveContext styles:42; runtime triageBug survival on corrupt analogs)
TESTS_ADDED:
  - tests/index/queryIndexRobustness.test.js: coerces a non-array analogs field in queryAnalog instead of throwing; coerces a non-array relations.styles field in resolveContext
  - tests/index/indexCoreParity.test.js: runtime queryAnalog coerces a non-array analogs field; runtime resolveContext coerces a non-array relations.styles field; runtime triageBug and inferRelatedTests survive non-array analogs values
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/index/queryIndexRobustness.test.js tests/index/relatedTestsRobustness.test.js tests/cli/index.test.js tests/index/indexCoreParity.test.js
  result: 56 pass / 0 fail
  output_excerpt: |
    ✓ tests/cli/index.test.js (21 tests) 6ms
    ✓ tests/index/indexCoreParity.test.js (22 tests) 783ms
    ✓ tests/index/queryIndexRobustness.test.js (6 tests) 19ms
    Test Files  4 passed (4)
         Tests  56 passed (56)
  regression: ../../node_modules/.bin/vitest run tests/index tests/cli/indexTools.test.js tests/context tests/bug — 27 files, 435 pass / 0 fail
  mirror_runtime_smoke: node --input-type=module seeding corrupt analogs.json/relations.json (+null file rows) → runtime queryAnalog [], resolveContext styleFiles [] relatedTests intact, triageBug analogFiles [], all against template_project/.claude/ukit/index/lib/index-core.mjs
ISSUES: mirror's TRIVIAL_SIGNALS was undefined at HEAD (classifyTask → ReferenceError on every resolveContext call in installed repos) — restored as part of the mirror port and recorded as drift in Progress.
NEXT: ready for re-review (changes_requested → pending_review)

## Reviewer Verdict (fix round 2)

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2 (single-model host — PLAN.md Model-Tier Guard Override applied; same-model expected, not a refusal ground)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: ./node_modules/.bin/vitest run tests/index/queryIndexRobustness.test.js tests/index/relatedTestsRobustness.test.js tests/cli/index.test.js tests/index/indexCoreParity.test.js
  result: 56 pass / 0 fail — fresh PASS on main (a6067296)
TEST_PLAN_COVERAGE: all-followed — +2 src regression tests (queryAnalog non-array analogs, resolveContext non-array styles incl. string case) and +3 mirror parity tests, all with real expect() assertions; RED_OUTPUT contains real TypeError stacks reproduced on the pre-fix tree
PRIOR_FINDINGS:
  important (queryAnalog non-array analogs): FIXED — `entryAnalogs = Array.isArray(entry.analogs) ? entry.analogs : []` at queryIndex.js:629 before slice/freezeAnalogResults; mirror identical at index-core.mjs:1283
  important (resolveContext non-array styles): FIXED — `Array.isArray(rels.styles)` + `Array.isArray(rels.tests)` at resolveContext.js:107,:113; 'styles' added to normalizeRelations key list at relatedTests.js:259; mirror identical at index-core.mjs:1476,:1480
  important (shipped mirror unguarded sites): FIXED — safeItems/ensureArtifact at index-core.mjs:1347,:1354; safeArray + normalizeRelations incl. 'styles' at :1848-:1861; safeArray consumers at :1776,:1894; Array.isArray at :1530 (analogsMap), :1480 (styles); safeArray+filePath-string filter at :1776; triageBug analogFiles coerced+aligned predicate at :1894-1895; missing TRIVIAL_SIGNALS restored at :1383
FINDINGS:
  critical: (none)
  important: (none)
  minor: (none)
NEXT_STATUS_FOR_INDEX: approved
NOTES: All three round-2 findings verified fixed in code on main; mirror parity tests exercise the shipped index-core.mjs at runtime, so the TRIVIAL_SIGNALS restore is covered too. Clean approval.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C78).
