# TASK-010 — preserving omp config migration (mergeOmpConfig + diffPlan wiring)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 D4
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-006, §5.2, §6, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Give `ukit install`/`ukit update` a semantic migration for `.omp/config.yml`:
detect legacy approval surfaces (`approvalMode: write`/`always-ask`,
`eval: prompt`, any `prompt` policy), write the new unattended map, and
preserve user-owned sections — modelRoles, extra top-level keys, extra
bash.patterns — idempotently, with the existing `.bak` backup doing the
"snapshot old config" half.

## Target Files

- `src/core/ompConfigMerge.js` — NEW: `mergeOmpConfig(existingText,
  renderedText) → { text, report }` per SPEC §7
- `src/core/diffPlan.js` — in `resolveFileAction`: for `targetPath` ending
  `.omp/config.yml` with string contents, run the merge; `action` compares
  merged text vs existing; attach `entry.migrationReport`
- `src/core/runInstallPipeline.js` or `src/core/applyPlan.js` — print the
  one-line migration report when `report.migrated` (SPEC §7 step 9)
- `tests/core/ompConfigMerge.test.js` — NEW

## Progress

<!-- executor appends milestone entries here per the fixed format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (regression) | legacy file (`approvalMode: write`, `eval: prompt`) → merged text parses to the FR-003 map; `report.legacyApprovalMode === 'write'`; `strippedPromptApprovals` contains `eval` | RED now | fixture YAML string |
| 2 | edge — idempotent | `mergeOmpConfig(mergeOmpConfig(x,r).text, r).text === mergeOmpConfig(x,r).text`; diffPlan `resolveFileAction`-level second pass = `unchanged` | RED now | migrated fixture |
| 3 | edge — preserve user sections | existing with custom `modelRoles.smart: my-model`, extra top-level `customKey`, extra `bash.patterns` entry → all three survive in merged text; report lists them | RED now | fixture YAML string |
| 4 | edge — prompt coercion | user `bash.patterns` entry with `approval: prompt` → emitted as `deny`, recorded in `coercedPromptPatterns`; user `tools.approval.<custom>: prompt` → dropped, recorded in `strippedPromptApprovals` | RED now | fixture YAML string |
| 5 | edge — unparseable | `yaml.parse`-failing existing → `{text: renderedText, report.parseError}` non-null; no throw | RED now | bad YAML string |
| 6 | unit | already-new file (post-TASK-009 live config) vs rendered template → `action: 'unchanged'`, `report.migrated: false` | RED/GREEN depending on wiring order | post-009 file state |

## Test Files

- `tests/core/ompConfigMerge.test.js` — all 6 cases (fixture strings inline;
  one case may read the repo files for case 6).

## Verification Commands

```bash
yarn test tests/core/ompConfigMerge.test.js
yarn test tests/core/diffPlan.test.js tests/core/applyPlan.test.js tests/core/buildPlan.test.js tests/cli/installCommand.test.js
```

## Acceptance Criteria

- [ ] `mergeOmpConfig` implements every rule in SPEC §7 (tools wins,
  modelRoles block-splice, patterns union+dedupe+prompt→deny, extra keys
  appended under the preserved marker comment, parseError fallback).
- [ ] Merged output re-parses as YAML for every fixture; comments in the
  rendered template survive; preserved regions carry the
  `# Preserved by UKit unattended migration (C35):` marker.
- [ ] diffPlan wiring fires only for `.omp/config.yml` string entries; other
  `overwrite_with_backup` paths untouched.
- [ ] Install path prints the migration report line when `migrated`.
- [ ] All 6 cases PASS fresh; diffPlan/applyPlan/install suites stay green.
- [ ] Reviewer verdict approved / approved_minor.

## Dependencies

- TASK-009 (rendered target = the FR-003 map; merge tests assert against it)

## Interfaces

- Consumes: the TASK-009 canonical approval map (assertion target);
  `yaml` package (already a dep); existing `entry` shape from
  `resolveFileAction` (`{targetPath, renderedContent, mergeStrategy}`).
- Produces: `mergeOmpConfig(existingText: string, renderedText: string) →
  { text: string, report: MigrationReport }` where `MigrationReport` =
  SPEC §5.2 shape; `entry.migrationReport` on diffPlan results;
  `[UKit] .omp/config.yml: migrated approval surface (...)` log line.

---

## Discussion

### 2026-09-20 · planner · unic-smart

@executor — keep the merge surgical: operate on the rendered template TEXT
(splices preserve its comments), not a full YAML round-trip (stringify
would drop every comment — the file's comments are load-bearing docs).
modelRoles is a flat scalar map — block-splice by locating `^modelRoles:`
through the next top-level key in both texts. Extra top-level keys may be
re-serialized via `yaml.stringify` under the preserved marker. The `.bak`
backup is already handled by `applyPlan.js` overwrite_with_backup — do NOT
add a second backup mechanism.

---

## Progress

- 2026-09-20 · executor · milestone: RED — tests written, module missing (34f466dc)
- 2026-09-20 · executor · milestone: GREEN — mergeOmpConfig + diffPlan wiring + pipeline report line (690cbcdf)

## Executor Report

- EXECUTOR_TOOL: Claude Code
- EXECUTOR_MODEL: claude-sonnet-4-6 (exact harness ID unavailable to executor; report as claude-sonnet-4-6)
- EXECUTOR_SUBAGENT: none (direct execution)

### RED_OUTPUT

```
$ yarn test tests/core/ompConfigMerge.test.js
 FAIL  tests/core/ompConfigMerge.test.js [ tests/core/ompConfigMerge.test.js ]
Error: Failed to load url ../../src/core/ompConfigMerge.js (resolved id: ../../src/core/ompConfigMerge.js) in tests/core/ompConfigMerge.test.js. Does the file exist?
 ❯ loadAndTransform node_modules/vite/dist/node/chunks/dep-BK3b2jBa.js:51969:17
 Test Files  1 failed (1)
      Tests  no tests
error Command failed with exit code 1.
```

### Verification Output

```
$ yarn test tests/core/ompConfigMerge.test.js
 ✓ tests/core/ompConfigMerge.test.js (6 tests) 19ms
 Test Files  1 passed (1)
      Tests  6 passed (6)
Done in 0.45s.

$ yarn test tests/core/diffPlan.test.js tests/core/applyPlan.test.js tests/core/buildPlan.test.js tests/cli/installCommand.test.js
 ✓ tests/cli/installCommand.test.js (5 tests)
 Test Files  4 passed (4)
      Tests  50 passed (50)
Done in 0.58s.
```

- Status: PASS
- Note: `report.migrated` defined as `mergedText !== existingText` (any semantic
  change vs disk, including approval-surface rewrite) — satisfies §5.2 intent
  and keeps the byte-identical case `migrated:false` (case 6). Extra
  `tools.approval.<custom>: allow|deny` keys are spliced into the rendered
  approval map; `prompt` values dropped into `strippedPromptApprovals`. Worktree
  lacks `.omp/config.yml`/`.ukit/` (gitignored) — tests used temp-dir fixtures
  as planned. No live-file edits required.

---

## Reviewer Verdict

- VERDICT: approved_minor
- REVIEWER_MODEL: unknown (not sonnet — exact harness ID unavailable to reviewer)
- EXECUTOR_MODEL: claude-sonnet-4-6
- VERIFICATION_RERUN: PASS
  - `yarn test tests/core/ompConfigMerge.test.js` → 6/6 pass
  - `yarn test tests/core/diffPlan.test.js tests/core/applyPlan.test.js tests/core/buildPlan.test.js tests/cli/installCommand.test.js` → 50/50 pass
  - `yarn test tests/integration/installPipeline.test.js` → 138/138 pass
- REVIEW_NOTES:
  - SPEC §7 rules 1–9 all implemented: rendered `tools` wins, custom `approval.<k>` preserved for allow/deny and `prompt` dropped into `strippedPromptApprovals`; modelRoles block-splice; patterns union deduped by `match` with prompt→deny coercion; extra top-level keys re-emitted under the `# Preserved by UKit unattended migration (C35):` marker; parseError fallback returns rendered text; diffPlan attaches `migrationReport` and pipeline prints the one-line report.
  - Idempotency verified empirically beyond the shipped tests: merge output is rebuilt from `renderedText` each pass, so a 2nd/3rd `ukit update` produces byte-identical output with zero duplication of preserved patterns/keys (verified with a fixture containing custom modelRoles, custom approval key, extra pattern, and extra top-level key).
  - Backup: no second mechanism added — `mergeStrategy: overwrite_with_backup` preserved on the entry so applyPlan's existing `.bak` flow still snapshots the old file.
- FINDINGS (minor, non-blocking):
  1. `extractScalarMapSpan` stops at any column-0 line, so a col-0 comment inside an existing `modelRoles:` block would truncate the splice and silently drop trailing entries while `preservedModelRoles: true` is still reported. Rare formatting; low risk.
  2. `report.migrated` = `text !== existingText`, so a pure template-version drift (no actual approval migration) also prints `migrated approval surface (prompt→removed: 0, preserved: 0)` — slightly misleading log wording; cosmetic.
  3. The merge branch in `resolveFileAction` runs before the `mergeStrategy === 'skip'` check; if `.omp/config.yml` were ever downgraded to `skip` (no current code path does this — `isDocsTarget` only covers `docs/`), it would update instead of skipping. Latent only.
  4. Log format differs from SPEC §7.9 example (`preserved: N` count vs `modelRoles+N keys+N patterns`) — cosmetic.
- NEXT_STATUS_FOR_INDEX: `done`

## Reviewer Verdict (tier-qualified)

- VERDICT: approved_minor
- REVIEWER_MODEL: unic-smart (code-reviewer agent tier; harness backend: not exposed to this session)
- EXECUTOR_MODEL: claude-sonnet-4-6
- VERIFICATION_RERUN: PASS
  - `yarn test tests/core/ompConfigMerge.test.js` → 6/6 pass (re-run this round)
  - Prior round: diffPlan/applyPlan/buildPlan/installCommand → 50/50 pass; installPipeline integration → 138/138 pass
- REVIEW_NOTES:
  - Re-review scope = tier qualification only. Spot-checked the shipped diff (`18fe8602..HEAD`): SPEC §7 rules 1–9 implemented (rendered `tools` wins; custom `approval.<k>` allow/deny spliced, `prompt` → `strippedPromptApprovals`; modelRoles block-splice; patterns union deduped by `match` with `prompt`→`deny`; extra top-level keys under `# Preserved by UKit unattended migration (C35):` marker; parseError fallback → rendered text). diffPlan merge branch fires only for `.omp/config.yml` string targets; `overwrite_with_backup` preserved so applyPlan's `.bak` flow still snapshots. Pipeline prints the one-line migration report when `report.migrated`.
  - Prior REVIEWER_MODEL was rejected by `handoff-model-guard.sh` (required opus/unic-smart tier string); this verdict re-issues the same substantive outcome under the configured `handoff.reviewer.model = unic-smart` / `code-reviewer` tier.
- FINDINGS (minor, non-blocking — carried forward verbatim from prior verdict):
  1. `extractScalarMapSpan` stops at any column-0 line, so a col-0 comment inside an existing `modelRoles:` block would truncate the splice and silently drop trailing entries while `preservedModelRoles: true` is still reported. Rare formatting; low risk.
  2. `report.migrated` = `text !== existingText`, so a pure template-version drift (no actual approval migration) also prints `migrated approval surface (prompt→removed: 0, preserved: 0)` — slightly misleading log wording; cosmetic.
  3. The merge branch in `resolveFileAction` runs before the `mergeStrategy === 'skip'` check; if `.omp/config.yml` were ever downgraded to `skip` (no current code path does this — `isDocsTarget` only covers `docs/`), it would update instead of skipping. Latent only.
  4. Log format differs from SPEC §7.9 example (`preserved: N` count vs `modelRoles+N keys+N patterns`) — cosmetic.
- NEXT_STATUS_FOR_INDEX: `done`
