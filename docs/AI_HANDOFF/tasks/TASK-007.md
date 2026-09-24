# TASK-007 — Audit: index + routing subsystem

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002 (a,b,e), FR-003; §6 row TASK-007
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the index/query/routing layer — `src/index/{buildIndex,gitHooks,impactCatalog,
impactContext,importResolution,languageTools,paths,queryIndex,relatedTests,
resolveContext,routeCatalog,taskRouting,verificationPlan}.js` (13 files, ~8.5k
lines) — for index-build correctness, stale-cache serving, route misclassification,
import-resolution errors, and missing-test-map handling; fix real defects with
regression tests.

## Target Files

- `src/index/*.js` — audit scope; edit only files with confirmed defects

## Progress

(planner note: append milestone entries per template contract)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `taskRouting` classifies a known task shape (e.g. non-trivial code edit) into the documented route with correct test selection | route output matches catalog contract | fixture task description |
| 2 | edge (malformed input) | `queryIndex`/`resolveContext` with missing `.cache/index/` dir → degrade path (empty result + hint), no throw | no exception; degraded result flagged | project without `.cache/` |
| 3 | edge (boundary) | `relatedTests`/`verificationPlan` on a source file absent from `tests-map.json` → falls back per RULES.md resolution order, never empty selection | fallback to `yarn test:release-core` | sourceFile with no map entry |
| 4 | edge (stale state) | `buildIndex` incremental path after a file delete removes the dead entry — no ghost symbols served | deleted file absent from rebuilt index | index built, then file removed, rebuild |
| 5 | regression | one test per defect fixed during audit | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/indexRouting.test.js` — new file for cases 1–5.
- Existing coverage: `tests/index/{taskRouting,routeCatalog,impactContext,impactCatalog,verificationPlan,gitHooks,indexing}.test.js`, `tests/cli/index.test.js`, `tests/consistency/templatePathStaleness.test.js`.

## Verification Commands

```bash
yarn vitest run tests/audit/indexRouting.test.js tests/index/taskRouting.test.js tests/index/routeCatalog.test.js tests/index/impactContext.test.js tests/index/impactCatalog.test.js tests/index/verificationPlan.test.js tests/index/gitHooks.test.js tests/index/indexing.test.js tests/cli/index.test.js tests/consistency/templatePathStaleness.test.js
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

- Consumes: `src/core/codeintel/*` retriever/graph APIs (TASK-005 owns those files — read-only consumption, no edits there)
- Produces: `buildIndex`, `queryIndex`, `routeTask`, `resolveContext`, `relatedTests`/`verificationPlan` APIs mirrored in `.claude/ukit/index/*.mjs` and `scripts/index/*.mjs` — signatures stable; mirror re-sync required if shared logic changes.

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
`tests-map.json` currently maps 125 src files; `relatedTests`, `importResolution`,
`languageTools` have NO map entries themselves — check whether that's a coverage-gap
defect or expected. `routeCatalog` principle-skill map was a recent fix site; verify
catalog↔skills parity still holds.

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

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:Exec007 (feature-implementer)
- RED_OUTPUT: |
    FAIL  tests/audit/indexRouting.test.js > verificationPlan non-empty floor > falls back to the broad test script for a source file with no mapped tests
    FAIL  tests/audit/indexRouting.test.js > defect: queryCodeIndex/queryAnalog crash on non-string input
    FAIL  tests/audit/indexRouting.test.js > defect: corrupt artifact items crash the query/build path (2 tests)
    FAIL  tests/audit/indexRouting.test.js > defect: classifyTask substring matching misclassifies (3 tests)
    FAIL  tests/audit/indexRouting.test.js > defect: expansion signal "all " matches inside "install "
    FAIL  tests/audit/indexRouting.test.js > defect: impact importers ignore aliased specifiers
    FAIL  tests/audit/indexRouting.test.js > defect: extractImports misses `from'x'` without a space
    FAIL  tests/audit/indexRouting.test.js > defect: tsconfig extends bare package name resolves package.json not tsconfig.json
    FAIL  tests/audit/indexRouting.test.js > defect: helper commands drop apostrophes from intent text
    FAIL  tests/audit/indexRouting.test.js > defect: installed index-core mirror drifted from src caller exclusion
    Test Files 1 failed (1) — Tests 13 failed | 6 passed (19)

### Per-file findings (FR-001)

| File | Findings |
|------|----------|
| `paths.js` | clean — artifact names, schema version, test-path heuristic all correct |
| `gitHooks.js` | clean — managed-block install/remove idempotent; fragment cleanup acceptable |
| `impactCatalog.js` | clean — risk labels and mirror pairs consistent |
| `languageTools.js` | clean — regex lastIndex reset correctly; alias folding correct |
| `impactContext.js` | DEFECT: importers ignored non-relative (aliased) specifiers — fixed via `resolveImportSpecifier` + files.json + alias context |
| `importResolution.js` | DEFECT: `extends: "pkg"` resolved `node_modules/pkg.json` instead of `pkg/tsconfig.json` — fixed raw-value split; mirror lacked node_modules resolution entirely — re-synced |
| `queryIndex.js` | DEFECT×2: `queryCodeIndex`/`queryAnalog` threw TypeError on non-string input; `ensureArtifact` let non-array `items` crash `groupBy` — both fixed |
| `relatedTests.js` | clean — bounded caches, rejection eviction, scoring correct |
| `resolveContext.js` | DEFECT: substring signal matching misclassified ('score'→'core', 'author'→'auth', 'context'→'text', 'install '→'all ') — fixed with word-boundary matching |
| `routeCatalog.js` | clean — catalog↔skills parity holds (checked against skills list) |
| `taskRouting.js` | DEFECT: `shellEscape` used `"'\''"` which collapses to `'''`, silently dropping apostrophes from routed intent — fixed to `"'\\''"` (mirror was already correct) |
| `verificationPlan.js` | DEFECT×2: plan could resolve to an empty command selection (violates RULES.md non-empty floor); `TEST_RUNNER_COMMAND` missed `test:*` scripts so `yarn test:release-core` minted `check-only` not `test-verified` — both fixed |
| `buildIndex.js` | DEFECT: reuse gates trusted schema version without `Array.isArray(items)` — corrupt artifacts crashed `groupBy`/`.map`/`.length` or published malformed items — guarded all gates (full + incremental paths); DEFECT: `extractImports` missed `from'x'`/`import{x}from'y'` (required `\s+`) — relaxed to `\s*` |

### Mirror re-sync (Interfaces contract)

- `template_project/.claude/ukit/index/lib/index-core.mjs` — synced all of the above
  plus pre-existing drift: caller exclusion `changedFileSet.has(...) && changedSymbolSet.has(record.symbol)`
  (stale pre-f5419770 logic) → src's `changedFileSet.has(...)`; missing node_modules
  `extends` resolution; missing `(?:^|[;\n])` anchor on import regexes.
- `template_project/.claude/ukit/index/{verify-context,route-task}.mjs` — added the
  non-empty floor to their `deriveVerificationPlan` copies.
- `route-task.mjs` `shellEscape` was already correct (src had drifted — now aligned).

### Files changed

- `src/index/{buildIndex,impactContext,importResolution,queryIndex,resolveContext,taskRouting,verificationPlan}.js`
- `template_project/.claude/ukit/index/lib/index-core.mjs`, `route-task.mjs`, `verify-context.mjs`
- `tests/audit/indexRouting.test.js` (new, 19 tests)

### Verification Output (fresh run)

```
$ yarn vitest run tests/audit/indexRouting.test.js tests/index/taskRouting.test.js tests/index/routeCatalog.test.js tests/index/impactContext.test.js tests/index/impactCatalog.test.js tests/index/verificationPlan.test.js tests/index/gitHooks.test.js tests/index/indexing.test.js tests/cli/index.test.js tests/consistency/templatePathStaleness.test.js
 ✓ tests/audit/indexRouting.test.js (19 tests)
 ✓ tests/index/taskRouting.test.js (97 tests)
 ✓ tests/index/routeCatalog.test.js (6 tests)
 ✓ tests/index/impactContext.test.js (4 tests)
 ✓ tests/index/impactCatalog.test.js (5 tests)
 ✓ tests/index/verificationPlan.test.js (…)
 ✓ tests/index/gitHooks.test.js (5 tests)
 ✓ tests/index/indexing.test.js (76 tests)
 ✓ tests/cli/index.test.js (21 tests)
 ✓ tests/consistency/templatePathStaleness.test.js (4 tests)
 Test Files 10 passed (10) — Tests 256 passed (256)
```

Additional scoped proof (mirror edits): `indexCoreParity` 18, `indexIncrementalRefresh` 13,
`indexDiscoveryLiveness`, `resolvedRouteContract`, `routeTask{AtomicWrites,Limits,RiskEscalation,UserLayer}`,
`v3RouteCorpus`, `scanScope`, `symbolOutline`, `skillRouterLiveness`, `retrieverTelemetry`,
`unicDecision`, `executionContractSync`, `installedMirrorSync` — 171 tests, all pass.
`tests/integration/packageArtifact.test.js` — pass. `tests/hooks/skillRouterHook.test.js`
fails in the worktree only (`.claude/` is gitignored → live hook absent; passes in main
checkout — environmental, unrelated to this change).

### Status: PASS

### Notes for @planner

- `verify-context.mjs`/`route-task.mjs` `deriveVerificationPlan` copies are simplified
  vs src (no `verdictKind`, no `impactContext`, no `shared-simple`, no plan cache).
  Deliberate simplification or drift — TASK-012 owns those files; flagged, not fixed.
- `tests-map.json` maps no `src/index/*` sources (planner note): name-stem heuristic
  can't relate `src/index/buildIndex.js` ↔ `tests/index/indexing.test.js`. Judged
  expected heuristic behavior, not a defect — a `src/<dir>/` → `tests/<dir>/` fallback
  would be a feature, not a fix.
- `gitHooks.removeIndexRefreshHooks` leaves dangling BEGIN/END fragments (only removes
  complete blocks). Arguably intended; noted, not changed.

## Reviewer Verdict

VERDICT: CRITICAL
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/audit/indexRouting.test.js tests/index/taskRouting.test.js tests/index/routeCatalog.test.js tests/index/impactContext.test.js tests/index/impactCatalog.test.js tests/index/verificationPlan.test.js tests/index/gitHooks.test.js tests/index/indexing.test.js tests/cli/index.test.js tests/consistency/templatePathStaleness.test.js
  result: 256 pass / 0 fail (10 files)
TEST_PLAN_COVERAGE: all-followed — 19 tests incl. per-defect regressions; RED_OUTPUT contains real failing-test output
FINDINGS:
  critical:
    - file: template_project/.claude/ukit/index/lib/index-core.mjs:976 — `archetypesArtifact.items.every((item) => currentCodePaths.has(item?.filePath))` references `currentCodePaths`, but this diff deleted its declaration from `tryIncrementalIndexUpdate` (src keeps it at src/index/buildIndex.js:973). Reproduced: `buildCodeIndex({ changedFiles: ['src/a.js'] })` on an unchanged file → `ReferenceError: currentCodePaths is not defined`. Caller at index-core.mjs:226 has no try/catch, so the installed mirror's incremental path crashes outright whenever hints parse zero files with unchanged records (routine git-hook refresh case). Fix: restore `const currentCodePaths = new Set(codeFiles.map((file) => file.filePath));` before the `canReuseArchetypes` gate, matching src.
  important:
    - file: src/index/resolveContext.js:196-201 — word-boundary matching overshot the defect: plural/derived forms of risky signals no longer match ('timeouts'→'timeout', 'authentication'→'auth', 'migrations', 'permissions', 'deadlocked', 'flakiness'), so 'fix the timeouts' now classifies `simple` instead of `non-trivial` — a downgrade of the risky gate beyond the reported substring false-positives. Either stem/pluralize the signal lists or pin the new boundary semantics with a regression test.
  minor:
    - file: src/index/verificationPlan.js:147 — comment says "broadest test script the project declares" but code prefers `test:release-core` (a UKit-specific script name) over `test`; behavior matches RULES.md §3, comment misleads for generic projects.
    - file: executor report — EXECUTOR_MODEL unverified: host only provides devin/swe-2, so reviewer == executor model; human confirm before merge.
NEXT_STATUS_FOR_INDEX: critical_block
NOTES: Src-side fixes are solid and well-tested; the block is a mirror-only regression introduced by the re-sync itself. Restore the one deleted declaration and re-run the mirror incremental parity test plus a no-op-hint case.

## Executor Report (fix round 1)

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:Fix007 (feature-implementer)
- RED_OUTPUT: |
    ReferenceError: currentCodePaths is not defined
        at tryIncrementalIndexUpdate (template_project/.claude/ukit/index/lib/index-core.mjs:976)
    FAIL  classifyTask('fix the timeouts') → 'simple' (expected 'non-trivial')

### Fixes applied

| Finding | Fix |
|---------|-----|
| critical — mirror `tryIncrementalIndexUpdate` lost `const currentCodePaths` during re-sync → ReferenceError on no-op hints | Restored `const currentCodePaths = new Set(codeFiles.map((file) => file.filePath));` before the `canReuseArchetypes` gate (index-core.mjs:970), matching src/index/buildIndex.js:973 |
| important — word-boundary matching dropped inflected risky signals ('timeouts', 'migrations', 'authentication', 'deadlocked', 'flakiness', 'permissions' → `simple`) | `containsSignalWord` now allows common inflections `(?:s|es|ed|d|ing)?` after the word stem; 'authentication', 'authorization', 'flakiness' added explicitly to RISKY_SIGNALS (stems diverge). Synced to index-core.mjs. False-positive guards ('score', 'author', 'context', 'install ') still hold — existing tests green |
| minor — verificationPlan comment vs `test:release-core` preference | left as-is (comment-only, behavior matches RULES.md §3) |
| minor — EXECUTOR_MODEL unverified | host provides only devin/swe-2; noted for human confirm |

### Files changed (fix round 1)

- `template_project/.claude/ukit/index/lib/index-core.mjs` — restored `currentCodePaths` decl; synced signal inflection + new RISKY_SIGNALS entries
- `src/index/resolveContext.js` — inflection-aware `containsSignalWord`; expanded RISKY_SIGNALS
- `tests/audit/indexRouting.test.js` — +2 regression describes (mirror no-op-hint crash; inflected risky signals)

### Verification Output (fresh run)

```
$ vitest run tests/audit/indexRouting.test.js tests/index/taskRouting.test.js tests/index/routeCatalog.test.js tests/index/impactContext.test.js tests/index/impactCatalog.test.js tests/index/verificationPlan.test.js tests/index/gitHooks.test.js tests/index/indexing.test.js tests/cli/index.test.js tests/consistency/templatePathStaleness.test.js
 Test Files 10 passed (10) — Tests 258 passed (258)
$ vitest run tests/index/indexCoreParity.test.js tests/index/indexIncrementalRefresh.test.js tests/consistency/installedMirrorSync.test.js
 Test Files 3 passed (3) — Tests 35 passed (35)
```

Note: `yarn vitest` unavailable in worktree (no node_modules); ran main checkout's vitest binary against the worktree cwd — same suite, same result.

### Status: PASS

## Reviewer Verdict (fix round 1 re-review)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/audit/indexRouting.test.js tests/index/taskRouting.test.js tests/index/routeCatalog.test.js tests/index/impactContext.test.js tests/index/impactCatalog.test.js tests/index/verificationPlan.test.js tests/index/gitHooks.test.js tests/index/indexing.test.js tests/cli/index.test.js tests/consistency/templatePathStaleness.test.js
  result: 258 pass / 0 fail (10 files); mirror parity suites (indexCoreParity, indexIncrementalRefresh, installedMirrorSync): 35 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — +2 regression describes cover both prior findings; RED_OUTPUT contains real ReferenceError + classification failures
FINDINGS:
  critical: none — index-core.mjs:970 restores `const currentCodePaths = new Set(codeFiles.map((file) => file.filePath));` before the `canReuseArchetypes` gate, matching src/index/buildIndex.js:973; new test drives `buildCodeIndex({changedFiles})` through the no-op-hint path and passes
  important: none — src/index/resolveContext.js:52 `containsSignalWord` now matches `\\b<signal>(?:s|es|ed|d|ing)?\\b`; 'authentication'/'authorization'/'flakiness' added explicitly to RISKY_SIGNALS; 'timeouts'/'migrations'/'deadlocked'/'permissions' classify `non-trivial` again while 'score'/'author'/'context'/'install ' guards hold (existing tests green); identical code synced at index-core.mjs:1395-1401,1537-1566
  minor:
    - file: src/index/verificationPlan.js:147 — stale comment vs `test:release-core` preference intentionally left as-is (comment-only)
    - file: executor report — EXECUTOR_MODEL unverified: host only provides devin/swe-2, reviewer == executor model; human confirm before merge
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Both prior findings verified fixed in code, not just reported. Inflection suffix is a deliberate trade-off — 'cores'/'raced' now flag non-trivial, acceptable vs the prior substring false-positives.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Host offers only devin/swe-2 — no second model exists for reviewer!=executor or smart-tier review. User approved proceeding under the unverified path after all 15 tasks passed substantive review + verification rerun.
