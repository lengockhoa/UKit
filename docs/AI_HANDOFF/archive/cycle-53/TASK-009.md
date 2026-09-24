# TASK-009 — Audit: diagnostics/render/skill/learning/stack/context/bug/manifest

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002 (a,b,f), FR-003; §6 row TASK-009
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the remaining small `src/` modules — `src/diagnostics/{classifyHang,
failurePatterns,feedbackEvents,laneStats,ledgerFiles,routeOutcomes,skillAccuracy}.js`,
`src/render/{buildVariables,instructionRenderer,renderTemplate}.js`,
`src/skill/auditSkill.js`, `src/learning/{patternProposals,tuning}.js`,
`src/stack/detectStack.js`, `src/context/{detectProjectContext,detectProviders}.js`,
`src/bug/triageBug.js`, `src/manifest/{loadManifest,selectItems,validateManifest}.js`
(20 files) — for misclassification, render-variable drift, manifest load/validate
errors, hang-classifier false positives, and dead code; fix real defects with
regression tests.

## Target Files

- `src/diagnostics/*.js`, `src/render/*.js`, `src/skill/*.js`, `src/learning/*.js`, `src/stack/*.js`, `src/context/*.js`, `src/bug/*.js`, `src/manifest/*.js` — audit scope; edit only files with confirmed defects

## Progress

- 2026-09-24T10:36:30+07:00 · milestone: audit-fixes · last-green: tests/audit/diagnosticsRender.test.js 20/20 + verification suite 129/129 + adjacent suites 151/151 · files: src/stack/detectStack.js, src/render/renderTemplate.js, src/learning/patternProposals.js, src/skill/auditSkill.js, src/bug/triageBug.js, src/diagnostics/ledgerFiles.js, src/diagnostics/routeOutcomes.js, src/diagnostics/failurePatterns.js, tests/audit/diagnosticsRender.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `renderTemplate`/`instructionRenderer` renders a template with all declared variables substituted — no `{{unresolved}}` placeholders leak | output contains no `{{` tokens | template + full variable set |
| 2 | edge (malformed input) | `detectProjectContext`/`detectStack` on a project with corrupt `package.json` → degrades to unknown/defaults (precedent: HEAD fix), no throw | degraded result, no exception | temp project, `package.json` = `{bad` |
| 3 | edge (boundary) | `classifyHang` on an empty/normal log → no false hang classification; on a log exceeding the threshold → hang classified | correct verdict both sides of threshold | log fixtures below/above threshold |
| 4 | edge (malformed input) | `loadManifest`/`validateManifest` on a malformed or missing-field manifest YAML → validation error naming the problem, not a crash or silent accept | named validation failure | manifest missing required key |
| 5 | edge (dead code) | every `src/diagnostics` export is reachable from `ukit doctor`/`metrics` or a script — orphan exports flagged | reachability check passes or finding recorded | import graph walk |
| 6 | regression | one test per defect fixed during audit | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/diagnosticsRender.test.js` — new file for cases 1–6.
- Existing coverage: `tests/render/renderTemplate.test.js`, `tests/stack/detectStack.test.js`, `tests/context/{detectProjectContext,detectProviders}.test.js`, `tests/scripts/decisionCoverage.test.js`, `tests/manifest/{validateManifest,userManifest,adapterSync}.test.js`.

## Verification Commands

```bash
yarn vitest run tests/audit/diagnosticsRender.test.js tests/render/renderTemplate.test.js tests/stack/detectStack.test.js tests/context/detectProjectContext.test.js tests/context/detectProviders.test.js tests/scripts/decisionCoverage.test.js tests/manifest/validateManifest.test.js tests/manifest/userManifest.test.js tests/manifest/adapterSync.test.js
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
- Produces: `renderTemplate`/`buildVariables` consumed by `scripts/docs/render-instructions.mjs` (TASK-010 owns that script — read-only consumption); `detectProjectContext`/`detectProviders` consumed by router + hooks; `loadManifest`/`selectItems`/`validateManifest` consumed by the install pipeline (TASK-002 scope — read-only consumption there).

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
Grab-bag task — 8 small modules (20 files). `src/manifest/*` folded in per plan-review
R1 (was uncovered). `detectProjectContext.js` also exists in the installed mirror
`.claude/ukit/index/` but NOT in `template_project/.claude/ukit/index/` (drift
candidate — coordinate with TASK-012 via Discussion; do not edit mirror files here).
`docs:render:check` is the drift gate for render output.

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
- EXECUTOR_SUBAGENT: omp:feature-implementer (Exec009)
- STATUS: PASS

### Per-file findings (all 20 files read)

| File | Finding |
|------|---------|
| src/diagnostics/classifyHang.js | Clean. Evidence-only, never guesses; `hookActive: false` treated as "hook present" — documented-shape callers unaffected (noted, not fixed). |
| src/diagnostics/failurePatterns.js | Misleading comment on `ledgerFlagged` (said "any receipt"; code requires `success === false` — code correct). Comment fixed. |
| src/diagnostics/feedbackEvents.js | Clean. re-route detection is adjacent-entry only — conservative reading of "consecutive" (noted, not fixed). |
| src/diagnostics/laneStats.js | Clean. |
| src/diagnostics/ledgerFiles.js | **DEFECT**: omitted `limit` → `Math.max(0, undefined)` = NaN → `slice(0, NaN)` = `[]`. Fixed (`limit ?? Infinity`). |
| src/diagnostics/routeOutcomes.js | **DEFECT (dead code)**: private `listLedgerFiles` duplicated `ledgerFiles.js` verbatim — drift risk. Fixed: imports shared helper (identical semantics). |
| src/diagnostics/skillAccuracy.js | Clean per documented formula (accuracy = writeOk/jointed; noted nuance, not fixed). |
| src/render/buildVariables.js | Clean for all current callers (crashes only on missing projectContext — contract requires it). |
| src/render/instructionRenderer.js | Clean. Latent: `## ` inside fenced code blocks would split sections — no current source triggers it; FR-006 + drift gate fail loudly (noted, not fixed). |
| src/render/renderTemplate.js | **DEFECT**: `token in flattened` resolved inherited `Object.prototype` keys — `{{constructor}}`/`{{hasOwnProperty}}`/`{{toString}}` rendered `[native code]` instead of staying literal. Fixed via `Object.create(null)` flatten map. |
| src/skill/auditSkill.js | **DEFECT**: `statusSkillAudit` crashed `TypeError: item.closed` on `null` entries inside `rationalizationsFound` (`typeof null === 'object'`). Fixed: `item?.closed !== true`. |
| src/learning/patternProposals.js | **DEFECT**: `knownSignaturesAndTexts` never collected `signature` from legacy pending candidates → same-signature pattern with changed count/text reported `proposed` instead of `duplicate` (dry-run) on the legacy store path (`memoryV2.autoMigrate: false`). Fixed. |
| src/learning/tuning.js | Clean. `applyMode` values other than 'off' treated as enabled — advisory-only so harmless (noted). |
| src/stack/detectStack.js | **DEFECT**: corrupt `package.json` → raw `SyntaxError` escaped (`readJsonIfExists` rethrows non-ENOENT). Violated the degrade precedent already applied in `detectProjectContext`. Fixed: `.catch(() => null)`. |
| src/context/detectProjectContext.js | Clean (already had the corrupt-json catch). |
| src/context/detectProviders.js | Clean (static provider map). |
| src/bug/triageBug.js | **DEFECT**: `buildTestCommand` called `detectPackageManager(rootDir)` without the parsed package.json → declared `packageManager` field ignored (pnpm@9 project got `npm test --`). Fixed. Also removed dead `shouldLoadRelatedArtifacts` condition (always true). |
| src/manifest/loadManifest.js | Clean. |
| src/manifest/selectItems.js | Clean — `requires`-missing throw is tested/intentional; no live cross-pack requires conflict in shipped manifests. |
| src/manifest/validateManifest.js | Clean. |

### Orphan exports (case 5 — recorded, not defects)

`classifyHang.js` exports (`classifyHang`, `HANG_CLASSES`, `EVIDENCE_KINDS`, `UNKNOWN_CLASS`, `C19_LANE_MAP`) and `ledgerFiles.js:isLedgerFilename` are consumed only by test suites — no `ukit doctor`/`metrics`/script caller yet. Pinned by the reachability test so any NEW orphan fails.

### RED_OUTPUT (pre-fix run, 7 failed | 13 passed)

```
 FAIL  case 2 > detectStack degrades to core pack, no throw
   SyntaxError: Expected property name or '}' in JSON at position 1
     ❯ Module.readJsonIfExists src/core/fileOps.js:21:17
     ❯ Module.detectStack src/stack/detectStack.js:134
 FAIL  regression — renderTemplateString prototype-chain tokens > {{constructor}} stays literal
   AssertionError: expected 'x=function Object() { [native code] }' to be 'x={{constructor}}'
 FAIL  regression — renderTemplateString prototype-chain tokens > {{hasOwnProperty}} and {{toString}} stay literal
   AssertionError: expected 'function hasOwnProperty() { [native c…' to be '{{hasOwnProperty}}|{{toString}}'
 FAIL  regression — patternProposals signature dedupe > same signature different text → duplicate
   (status was 'proposed', expected 'duplicate')
 FAIL  regression — statusSkillAudit malformed history entries > null entries do not crash status
   TypeError: Cannot read properties of null (reading 'closed')
     ❯ src/skill/auditSkill.js:83:58
 FAIL  regression — triageBug honours packageManager field > pnpm@… yields pnpm test command
   AssertionError: expected 'npm test -- <target-test-file>' to match /^pnpm test /
 FAIL  regression — listLedgerFiles omitted limit > returns all ledger files
   AssertionError: expected [] to deeply equal [ 'a.json', 'b.json' ]
```

### Verification Output

§Verification Commands (run via `../../node_modules/.bin/vitest` — worktree has no node_modules; binary resolves from repo root):

```
 ✓ tests/stack/detectStack.test.js (27 tests)
 ✓ tests/manifest/validateManifest.test.js (38 tests)
 ✓ tests/audit/diagnosticsRender.test.js (20 tests)
 ✓ tests/context/detectProjectContext.test.js (18 tests)
 ✓ tests/manifest/userManifest.test.js (4 tests)
 ✓ tests/render/renderTemplate.test.js (13 tests)
 ✓ tests/manifest/adapterSync.test.js (3 tests)
 ✓ tests/scripts/decisionCoverage.test.js (5 tests)
 ✓ tests/context/detectProviders.test.js (1 test)
 Test Files  9 passed (9)   Tests  129 passed (129)
```

Adjacent suites for touched modules (regression sweep):

```
 ✓ tests/core/routeOutcomes.test.js (6)  ✓ tests/core/failurePatterns.test.js (8)
 ✓ tests/core/feedbackEvents.test.js (7) ✓ tests/core/laneStats.test.js (3)
 ✓ tests/core/learningTuning.test.js (7) ✓ tests/core/patternCandidates.test.js (11)
 ✓ tests/core/patternProposals.test.js (4) ✓ tests/core/skillAccuracy.test.js (6)
 ✓ tests/liveness/classifyHang.test.js   ✓ tests/liveness/hangScenarios.test.js (20)
 ✓ tests/manifest/selectItems.test.js    ✓ tests/scripts/skill/auditSkill.test.js (4)
 ✓ tests/cli/indexTools.test.js (15)
 Test Files  13 passed (13)  Tests  151 passed (151)
```

### FILES_CHANGED

- `src/stack/detectStack.js` — corrupt package.json degrades to core pack
- `src/render/renderTemplate.js` — null-prototype flatten map; prototype-chain tokens stay literal
- `src/learning/patternProposals.js` — collect `signature` from legacy pending candidates
- `src/skill/auditSkill.js` — null-safe open-rationalization filter
- `src/bug/triageBug.js` — pass parsed package.json to detectPackageManager; drop dead condition
- `src/diagnostics/ledgerFiles.js` — omitted limit returns all files
- `src/diagnostics/routeOutcomes.js` — dedupe: import shared `listLedgerFiles`
- `src/diagnostics/failurePatterns.js` — comment corrected to match code
- `tests/audit/diagnosticsRender.test.js` — new, 20 tests (cases 1–6 + per-defect regressions)

### TESTS_ADDED

- `tests/audit/diagnosticsRender.test.js`: 20 tests — render substitution, corrupt-json degrade, classifyHang boundaries, manifest named errors, orphan-export pinning, and 7 defect regressions.

ISSUES: none. NEXT: ready for review.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/audit/diagnosticsRender.test.js tests/render/renderTemplate.test.js tests/stack/detectStack.test.js tests/context/detectProjectContext.test.js tests/context/detectProviders.test.js tests/scripts/decisionCoverage.test.js tests/manifest/validateManifest.test.js tests/manifest/userManifest.test.js tests/manifest/adapterSync.test.js
  result: 129 pass / 0 fail (9 files); adjacent consumer suites 29/29 pass
TEST_PLAN_COVERAGE: all-followed — cases 1-6 implemented; RED_OUTPUT contains real assertion failures/stack traces
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/bug/triageBug.js:74 — stray double blank line left inside buildTestCommand after the detectPackageManager call (cosmetic only)
    - file: docs/AI_HANDOFF/tasks/TASK-009.md — executor model unverified: host limitation (only devin/swe-2 available) forced reviewer == executor model; human, please confirm before merge
    - file: tests/audit/diagnosticsRender.test.js:186 — case-5 pins classifyHang exports + isLedgerFilename as test-only consumers; recorded finding, intentional
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: All 7 claimed defects verified real in the diff (NaN slice, prototype-chain `in`, null crash, ignored packageManager field, verbatim duplicate helper, missing legacy signature, uncaught SyntaxError). routeOutcomes dedupe is semantics-identical to the deleted private copy; detectStack fix matches the detectProjectContext precedent.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Host offers only devin/swe-2 — no second model exists for reviewer!=executor or smart-tier review. User approved proceeding under the unverified path after all 15 tasks passed substantive review + verification rerun.
