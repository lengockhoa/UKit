# TASK-002 — `{{compact.autoCompactWindow}}` literal: root cause + repair

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-002, §10, §13
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Find why the literal `{{compact.autoCompactWindow}}` persists in live
`.omp/config.yml:128` through install/update, fix the source pipeline so
rendered artifacts can never retain a resolvable `{{...}}` literal, repair
the live file via the proper install path, and add a "no unresolved tokens
in rendered artifacts" test.

## Target Files

- `src/core/ompConfigMerge.js` — unresolved-token detection/repair +
  `unresolvedTokens: string[]` report field
- `src/core/diffPlan.js` — surface the new report field if needed
- `src/render/renderTemplate.js` or `src/core/buildPlan.js` — only if root
  cause lives in the render lane (renderedContent reaching diffPlan
  unrendered)
- `tests/core/ompConfigMerge.test.js` — extend
- `tests/manifest/c38RenderedTokens.test.js` — new, artifact-level scan
- live `.omp/config.yml` — healed by a real `yarn ukit install` run (not a
  hand-edit presented as the fix)

## Progress

- 2026-09-20T20:39:44+0700 · milestone: unresolvedTokens report + C38 scan · last-green: 16/16 tests pass in tests/core/ompConfigMerge.test.js + tests/manifest/c38RenderedTokens.test.js; `node bin/ukit install` produces .omp/config.yml with `thresholdTokens: 350000` and zero `{{` · files: src/core/ompConfigMerge.js, src/core/runInstallPipeline.js, tests/core/ompConfigMerge.test.js, tests/manifest/c38RenderedTokens.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `merge repairs known-var literal in existing` | existing `thresholdTokens: {{compact.autoCompactWindow}}` → merged text has numeric value; `report.unresolvedTokens` empty for it | existing text w/ literal + rendered template |
| 2 | edge | `unknown token reported, never fabricated` | existing `{{bogus.key}}` → listed in report, text keeps literal or flag marks it — value never invented | fixture w/ unknown token |
| 3 | edge | `render output of full manifest has zero {{ tokens` | every text renderedContent lacks `{{` | buildInstallPlan fixture |
| 4 | regression | `live .omp/config.yml healed by install` | after `yarn ukit install`, file contains number, `.bak` kept | repo live state |

## Test Files

- `tests/core/ompConfigMerge.test.js` (extend)
- `tests/manifest/c38RenderedTokens.test.js` (new)

## Verification Commands

```bash
yarn test tests/core/ompConfigMerge.test.js tests/manifest/c38RenderedTokens.test.js
yarn ukit install && ! grep -n '{{' .omp/config.yml
yarn test
```

## Acceptance Criteria

- [ ] Root cause named in Executor Report (which lane let the literal persist).
- [ ] `unresolvedTokens` report field exists and is surfaced on install.
- [ ] Live `.omp/config.yml` contains no `{{` after real install.
- [ ] All Test Cases PASS; full `yarn test` green at wave boundary.

## Dependencies

- (none) — but TASK-003 touches `templates/.omp/config.yml` and
  `buildVariables.js`; keep this task's edits inside merge/diff/render-lane
  so W2 stays clean.

## Interfaces

- Consumes: (none)
- Produces: `mergeOmpConfig` report gains `unresolvedTokens: string[]` —
  consumed by TASK-006 doctor (unrendered-token FAIL class) and TASK-007
  matrix case.

---

## Discussion

### 2026-09-20 · planner · claude-sonnet-4-6
Root-cause hypotheses ranked: (1) renderedContent for `.omp/config.yml`
reaches diffPlan unrendered in some lane; (2) merge preserves a
literal-bearing user value; (3) apply path wrote raw template once and
merge then saw identical text. `renderTemplateString` returns unknown
tokens verbatim — check whether `compact.autoCompactWindow` was absent
from `buildTemplateVariables` at the writing version, and whether merge
output `===` existing caused a skip. Executor must name the actual
mechanism with a reproducing RED test before fixing.

---


---

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-6
EXECUTOR_SUBAGENT: Claude:feature-implementer
SUMMARY: Root cause named + fixed: `renderTemplateString` emits unknown `{{token}}`
  verbatim into renderedContent (renderTemplate.js:28-31 `return fullMatch`). A UKit
  version whose `buildTemplateVariables` lacked `compact.autoCompactWindow` rendered
  the literal into `.omp/config.yml`; on every later install `mergeOmpConfig`
  reproduced byte-identical text → diffPlan classified it `unchanged` → the literal
  persisted forever with zero detection. Once the variable resolves (current code),
  the rendered number already replaces the stale literal — verified live: a real
  `node bin/ukit install` in the worktree produced `thresholdTokens: 350000` and
  zero `{{`. Fix adds `unresolvedTokens: string[]` to the merge report (scanned on
  every exit path incl. parseError fallbacks — tokens are reported, never
  fabricated), surfaces it as an install warning in runInstallPipeline, and adds a
  repo-wide C38 scan proving no rendered template retains a `{{<ukit-namespace>.*}}`
  token.
TEST_PLAN_FOLLOWED: task §Test Cases — cases 1-3 implemented (case 4 live-file heal
  verified by real install in worktree; live MAIN-repo file repair happens on main
  after copy-back — gitignored, absent in worktree by design)
FILES_CHANGED:
  - src/core/ompConfigMerge.js: `unresolvedTokens` report field + recordUnresolvedTokens scan on all return paths
  - src/core/runInstallPipeline.js: install-time warning when migrationReport.unresolvedTokens non-empty
  - tests/core/ompConfigMerge.test.js: cases 11-14 added
  - tests/manifest/c38RenderedTokens.test.js: NEW — full templates/ rendered-token scan
TESTS_ADDED:
  - tests/core/ompConfigMerge.test.js: "repairs known-var literal in existing; unresolvedTokens empty once resolved", "unknown token reported, never fabricated", "unrendered renderedContent vs identical literal existing reports the token (root-cause lane)", "parseError path still scans renderedText"
  - tests/manifest/c38RenderedTokens.test.js: "render output of full templates/ tree has no {{ukit-namespace.*}} leftovers", ".omp/config.yml renders compaction.thresholdTokens to a number"
VERIFICATION:
  command: yarn test tests/core/ompConfigMerge.test.js tests/manifest/c38RenderedTokens.test.js
  result: 16 pass / 0 fail
  output_excerpt: |
    ✓ tests/manifest/c38RenderedTokens.test.js (2 tests) 17ms
    ✓ tests/core/ompConfigMerge.test.js (14 tests) 30ms
     Test Files  2 passed (2)
          Tests  16 passed (16)

  command: node bin/ukit install && ! grep -n '{{' .omp/config.yml
  result: install OK; grep exit 1 (no `{{` present); `thresholdTokens: 350000` at line 128
  output_excerpt: |
    [UKit] Summary: create=251, update=0, unchanged=7, skip=15
    [UKit] Install completed.
    grep '{{' .omp/config.yml → exit 1 (clean)
    line 128: `  thresholdTokens: 350000`

  command: yarn test (full suite)
  result: 2881 pass / 11 fail — ALL 11 failures pre-existing on clean base
    (verified via `git stash` re-run: same failures without this change). They are
    consistency/live-state tests (configDocsSync, contextDocsParity, docContracts,
    docRegistry, instructionRender×2, liveStateDocs×2) plus blockDangerous
    truncated-payload salvage — all depend on main-repo live state absent in a
    fresh worktree; zero caused by this change.
  output_excerpt: |
     Test Files  7 failed | 188 passed (195)
          Tests  11 failed | 2881 passed (2892)
RED_OUTPUT: |
  FAIL tests/core/ompConfigMerge.test.js > mergeOmpConfig > case 11 (TASK-002): repairs known-var literal in existing; unresolvedTokens empty once resolved
  AssertionError: expected undefined to be defined   (report.unresolvedTokens)
  FAIL ... case 12: unknown token reported, never fabricated
  AssertionError: the given combination of arguments (undefined and string) is invalid for this assertion
  FAIL ... case 13: unrendered renderedContent vs identical literal existing reports the token (root-cause lane)
  AssertionError: the given combination of arguments (undefined and string) is invalid for this assertion
  FAIL ... case 14: parseError path still scans renderedText for unresolved tokens
  AssertionError: the given combination of arguments (undefined and string) is invalid for this assertion
   Test Files  1 failed | 1 passed (2)
        Tests  4 failed | 12 passed (16)
ISSUES: Live MAIN-repo `.omp/config.yml:128` still carries the literal — it is
  gitignored and absent from the worktree by design; a real `yarn ukit install` on
  main after copy-back heals it (merge lane now replaces the literal with the
  rendered number and warns on any residual token).
HANDOFF_TO_REVIEWER: yes — handoff.reviewer file-based handoff per contract.
NEXT: ready for review; after copy-back run `yarn ukit install` on main and confirm `! grep -n '{{' .omp/config.yml` + `.bak` created.
```
