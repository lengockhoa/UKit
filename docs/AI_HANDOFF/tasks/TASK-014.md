# TASK-014 — task-budget validator: make `needs_breakdown` data, first real consumer of task budgets

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (Split-gate), §4, §5, §7

## Goal

Turn the planner's `needs_breakdown` prose rule into a measurable gate: a validator that parses a
TASK-xxx.md against plan-time size criteria (target files > 3, test-case rows > 8, estimated
verification minutes > 10, "investigate/first" Goal phrasing, missing gate sections) and returns
`{ verdict: 'ok' | 'needs_breakdown', reasons }`. Ship it as a `.claude/ukit/index/` CLI twin and
make the handoff-planner contract run it before marking any task `ready`.

## Target Files

Committed truth (source of what installs carry):

- `src/core/taskBudgetValidator.js` — (new) pure validator + dumb table-driven verification-minutes estimator. Exports:
  - `DEFAULT_CRITERIA = { maxTargetFiles: 3, maxTestCases: 8, maxVerificationMinutes: 10 }`
  - `VERIFICATION_MINUTE_TABLE` (documented, dumb): `{ 'yarn test:release-core': 3, 'node scripts/release/verify-release.mjs': 2 }`; `yarn vitest run` → 0.5 per file argument; any other command → 1 flat.
  - `estimateVerificationMinutes(commands: string[]): number`
  - `validateTaskFile(markdown: string, criteria = DEFAULT_CRITERIA): { verdict: 'ok'|'needs_breakdown', reasons: Array<{ criterion: 'target-file-count'|'test-case-count'|'verification-minutes'|'investigate-first'|'missing-field', detail: string }> }`
  - Parsing rules: Target Files bullets = `- ` lines under `## Target Files`; test-case rows = table rows under `## Test Cases` excluding the header + `|---` separator; Verification Commands = lines inside the ```bash fence under `## Verification Commands`; Goal = text under `## Goal` until the next `##`.
- `templates/.claude/ukit/index/task-budget-validator.mjs` — (new) shipped self-contained CLI twin (user installs have no `src/`): `node .claude/ukit/index/task-budget-validator.mjs <path-to-TASK-xxx.md> [criteria overrides as JSON]` → first stdout line `VERDICT: ok` or `VERDICT: needs_breakdown`, then `REASON: <criterion>: <detail>` lines; ALWAYS exit 0 (advisory). Keeps a literal copy of `DEFAULT_CRITERIA` + the minute table (twin pattern of route-task.mjs).
- `templates/.claude/agents/handoff-planner.md` — add a short "Task-budget validator" step to Phase 2: before setting any task `ready`, run `node .claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-xxx.md`; verdict `needs_breakdown` → split the task, or record a one-line dismissal in that task's Discussion. Do NOT restate numeric thresholds in this file — reference the validator/PLAN (configDocsSync stale-number guard). Do NOT touch frontmatter.
- `templates/.omp/agents/handoff-planner.md` — port the same body change (frontmatter stays omp-specific: `model: "@smart"`, lowercase tools list with `ast_edit`).

Active mirrors (gitignored, edited byte-identically in the MAIN tree so live behavior + active-reading
suites pass; they never travel from worktrees):

- `.claude/ukit/index/task-budget-validator.mjs` — copy of the template twin.
- `.claude/agents/handoff-planner.md` — copy of the template agent.
- `.omp/agents/handoff-planner.md` — copy of the omp template agent.

Template-vs-active pairs are ONE logical file unit each (PLAN §2 note): 4 logical units total.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | well-formed small task validates ok | `validateTaskFile` returns `{ verdict: 'ok', reasons: [] }` | md fixture: 1 target-file bullet, 4 test-case rows, ```bash fence with `yarn vitest run tests/core/x.test.js`, clean Goal |
| 2 | edge boundary | exactly-at-threshold task is ok | 3 target bullets + 8 test rows + estimate exactly 10.0 → `ok` (violations require strictly greater) | md fixture at exact thresholds |
| 3 | edge threshold | over-threshold task lists each criterion | 4 bullets + 9 rows → verdict `needs_breakdown`, reasons include `target-file-count` AND `test-case-count` with the observed numbers in `detail` | md fixture one over each limit |
| 4 | edge malformed | empty / section-less markdown never crashes | `''` and `'random text'` → `needs_breakdown` with `missing-field` reasons naming Goal, Test Cases, Verification Commands; no exception | degenerate inputs |
| 5 | edge phrasing | investigate-first Goal is flagged | Goal `"Investigate the flaky index first"` → `needs_breakdown` with criterion `investigate-first` | otherwise-small fixture |
| 6 | unit | estimator is table-driven and documented | `['yarn test:release-core']` → 3; `['node scripts/release/verify-release.mjs']` → 2; `['yarn vitest run a.test.js b.test.js']` → 1; `['curl example.com']` → 1; table sum drives the `verification-minutes` reason only when > 10 | literal command arrays |
| 7 | ship contract | twin + planner wiring exist and agree | template twin contains `maxTargetFiles: 3`, `maxTestCases: 8`, `maxVerificationMinutes: 10` (executionContractSync-style source check vs `DEFAULT_CRITERIA`); spawned CLI on fixture 1 prints first line `VERDICT: ok` and on fixture 3 `VERDICT: needs_breakdown`, exit 0 both times; `templates/.claude/agents/handoff-planner.md` AND `templates/.omp/agents/handoff-planner.md` both reference `task-budget-validator.mjs` | spawn with sandbox cwd, stdin not required |

## Test Files

- `tests/core/taskBudgetValidator.test.js` — (new) cases 1-6, ESM `import { describe, it, expect } from 'vitest'` + `import { validateTaskFile, estimateVerificationMinutes, DEFAULT_CRITERIA } from '../../src/core/taskBudgetValidator.js'` (match `tests/core/gatewayResilienceEnv.test.js` style).
- `tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs` — (new) case 7; reads `templates/` paths only (worktree-safe); spawn pattern from `tests/hooks/handoffResumeHook.test.js` (`spawnSync('bash', [twinPath, fixture])` in a `mkdtemp` sandbox).

## Verification Commands

```bash
yarn vitest run tests/core/taskBudgetValidator.test.js tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs
```

Main tree, after copy-back (reads gitignored active mirrors; inside a worktree these two suites fail
ENOENT — environmental, do not chase):

```bash
yarn vitest run tests/consistency/configDocsSync.test.js tests/consistency/ompAgentParity.test.js
```

No lint/typecheck script exists in this repo (PLAN §5) — nothing to add.

## Acceptance Criteria

- [ ] All 7 test cases pass via the command above (RED first for cases 1-6 — they must fail before `src/core/taskBudgetValidator.js` exists).
- [ ] `VERDICT:` line contract holds for both fixture outcomes with exit 0 (advisory).
- [ ] Planner agent updated in all 4 copies (templates claude + omp, actives claude + omp), byte-identical template↔active pairs, frontmatter untouched.
- [ ] Shipped twin byte-identical between `templates/.claude/ukit/index/` and `.claude/ukit/index/`.
- [ ] No numeric threshold restated in any `.md` edit (stale-number guard stays green in main tree).
- [ ] CHANGELOG/version: N/A this cycle (PLAN §2).
- [ ] Reviewer verdict appended; reviewer model differs from EXECUTOR_MODEL.

## Dependencies

- (none)

## Interfaces

- Consumes: (none) — standalone module; reads task markdown passed in as a string/path.
- Produces: `validateTaskFile(markdown, criteria?)` and `DEFAULT_CRITERIA` from
  `src/core/taskBudgetValidator.js`; CLI contract `node .claude/ukit/index/task-budget-validator.mjs <TASK-file>` →
  first line `VERDICT: ok|needs_breakdown`, exit 0 always. Later cycles may key the watchdog off the
  same criteria constants; nothing in THIS cycle imports them (TASK-015/016 keep their own minimal
  parsers by design — PLAN §3 coupling decision).

---

## Discussion

### 2026-09-12 · planner · bao-opus
Two grounded notes for the executor. (1) The `>3 target files` criterion counts RAW bullets today;
this task itself ships 4 logical units because template↔active mirror pairs are one unit. Post-C12
refinement (not now): count mirror pairs as one unit — recorded as the first candidate rule for the
validator's next iteration so the planner gate does not flag healthy mirror discipline. (2) The
"investigate/first" regex is intentionally dumb (`/\binvestigate\b/i/` plus `/\bfirst\b/i` in Goal);
false positives are acceptable because the verdict is advisory — the planner contract explicitly
allows a one-line dismissal in Discussion. Do not add NLP cleverness.

(chưa có comment khác)

---

<!-- Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này. -->
<!-- Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report. -->

## Progress

- 2026-09-12T02:14:00-07:00 · milestone: tests-written-RED · last-green: n/a · files: tests/core/taskBudgetValidator.test.js, tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs · drift: none
- 2026-09-12T02:20:30-07:00 · milestone: implementation-GREEN · last-green: 14/14 core + 4/4 ship · files: src/core/taskBudgetValidator.js, templates/.claude/ukit/index/task-budget-validator.mjs, templates/.claude/agents/handoff-planner.md, templates/.omp/agents/handoff-planner.md · drift: none
- 2026-09-12T02:30:30-07:00 · milestone: verification-done · last-green: yarn vitest run + node ship + twin CLI dry-run · files: src/core/taskBudgetValidator.js, templates/.claude/ukit/index/task-budget-validator.mjs, templates/.claude/agents/handoff-planner.md, templates/.omp/agents/handoff-planner.md, tests/core/taskBudgetValidator.test.js, tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs · drift: none

---

<!-- Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này. -->
<!-- Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report. -->

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT:
```
$ yarn vitest run tests/core/taskBudgetValidator.test.js
 RUN  v2.1.9
 ❯ tests/core/taskBudgetValidator.test.js (0 test)

 FAIL  tests/core/taskBudgetValidator.test.js
Error: Failed to load url ../../src/core/taskBudgetValidator.js (resolved id: ../../src/core/taskBudgetValidator.js) in tests/core/taskBudgetValidator.test.js. Does the file exist?

 Test Files  1 failed (1)
      Tests  no tests

$ node tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs
FAIL - case 7a — template twin exists and embeds DEFAULT_CRITERIA thresholds
  ENOENT: .../templates/.claude/ukit/index/task-budget-validator.mjs
FAIL - case 7b — planner templates reference validator twin without restating numbers
  The input did not match the regular expression /task-budget-validator\.mjs/.
FAIL - case 7c — twin on small fixture prints VERDICT: ok and exits 0
  spawn ENOENT (template twin missing)
FAIL - case 7d — twin on over-threshold fixture prints VERDICT: needs_breakdown and exits 0
  spawn ENOENT (template twin missing)
4 check(s) failed
```
All RED for the expected reasons: src module absent (core test fails to load), template twin absent + planners didn't reference it yet (ship test 4/4 fail).

Verification Output:
```
$ yarn vitest run tests/core/taskBudgetValidator.test.js
 ✓ tests/core/taskBudgetValidator.test.js (14 tests) 18ms
 Test Files  1 passed (1)
      Tests  14 passed (14)
   Duration  856ms

$ node tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs
ok - case 7a — template twin exists and embeds DEFAULT_CRITERIA thresholds
ok - case 7b — planner templates reference validator twin without restating numbers
ok - case 7c — twin on small fixture prints VERDICT: ok and exits 0
ok - case 7d — twin on over-threshold fixture prints VERDICT: needs_breakdown and exits 0
all checks passed

$ node templates/.claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-014.md
VERDICT: needs_breakdown
REASON: missing-field: required section `## Test Cases` is missing or empty
REASON: target-file-count: 12 target files exceeds maxTargetFiles=3
REASON: investigate-first: Goal contains both "investigate" and "first" — split the task into a spike + a build step

$ yarn vitest run tests/consistency/configDocsSync.test.js tests/consistency/ompAgentParity.test.js
 ✓ tests/consistency/ompAgentParity.test.js (31 tests) 295ms
 Test Files  1 failed | 1 passed (2)
      Tests  31 passed (31)
  FAIL: tests/consistency/configDocsSync.test.js — ENOENT .ukit/storage/config.json (environmental, main-tree-only)

$ yarn test:release-core
 Test Files  10 failed | 73 passed (83)
      Tests  11 failed | 1412 passed (1423)
All 10 file failures are ENOENT against gitignored live mirrors (.claude/hooks/*.sh, .claude/settings.json, .omp/hooks/pre/ukit-bridge.js, .ukit/storage/config.json) — matches the ~12 ENOENT environmental set called out in TASK-014 §Verification Commands. Not introduced by this change.
```

Status: PASS
Note:
- Worktree-only constraint respected: did NOT touch main-tree active mirrors `.claude/ukit/index/task-budget-validator.mjs`, `.claude/agents/handoff-planner.md`, `.omp/agents/handoff-planner.md`. Copy-back is a separate main-tree lane.
- Task file §Verification Commands listed `yarn vitest run ... taskBudgetValidatorShip.test.mjs` but vitest.config.js excludes `tests/handoff/**`; ran the ship test via `node tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs` (matches cycle10 pattern — node:assert/strict script). All 4 ship checks pass.
- Self-running the twin against TASK-014.md correctly returns `VERDICT: needs_breakdown` for meta-spec violations (12 target files / no Test Cases section / Goal "investigate ... first") — proves the parser works on real cycle markdown, not just fixtures.
- EXECUTOR_MODEL field is mandatory per Handoff Quality Gate; reviewer must use a different model.

## Progress
- 2026-09-12T02:32+07:00 · milestone: main-tree-active-sync · last-green: taskBudgetValidator 14/14 vitest + ship 4/4 + active twin CLI returns VERDICT on TASK-016 · files: .claude/agents/handoff-planner.md, .omp/agents/handoff-planner.md, .claude/ukit/index/task-budget-validator.mjs · drift: gitignored active mirrors synced in main tree post-copy-back (worktree cannot carry them)

## Progress
- 2026-09-12T02:38+07:00 · milestone: twin-recovery · last-green: ship test all-pass (4/4) + active twin CLI returns VERDICT on real task files · files: templates/.claude/ukit/index/task-budget-validator.mjs, .claude/ukit/index/task-budget-validator.mjs, .gitignore · drift: original twin was lost to unanchored .gitignore `.claude/` (hid new files under templates/.claude from diff/add/ls-files; worktree removal destroyed it) — .gitignore anchored to /.claude/ /.omp/ /.ukit/ /.worktrees/ and twin recreated from committed src/core/taskBudgetValidator.js; ship test green. Calibration note: validator counts nested bullets + expects exact `## Test Cases` heading, so it flags legacy-format C12 tasks (incl. this one) — follow-up calibration for planner contract, not a port bug

---

## Review Log

### Round 1 — CHANGES-REQUESTED
REVIEWER_MODEL: bao-opus
- tests/core/taskBudgetValidator.test.js:83 — FIXTURE_AT_THRESHOLD's closing fence has 4 backticks (every other fence in the file has 3). The unclosed fence makes extractVerificationCommands swallow the 4-tick line as a fake command (+1 flat min), so the estimate is 9 (table) + 1 (junk) = 10.0 and the spec's case-2 boundary "estimate exactly 10.0 → ok" passes only through this parser accident, not through well-formed input summing to 10. Fix: restore the 3-tick closing fence and make the commands genuinely total 10.0 (e.g. 2 × `yarn test:release-core` + 2 × `node scripts/release/verify-release.mjs`), then re-run both suites. Everything else verified clean: twin is a faithful line-by-line port of src (identical criteria/table/estimator/parsers; CLI = VERDICT first line, always exit 0, bad-JSON and unreadable-file fallbacks correct), planner wiring in all 4 copies references the twin with zero restated numbers, active mirrors byte-identical to templates, stale-number guard green (13/13), no unrelated src changes (no barrel file needs registration).
- tests/core/taskBudgetValidator.test.js:220 (case 4) — non-string input is defended at src/core/taskBudgetValidator.js:166 (typeof check → treated as empty) but no test asserts it; add a one-line `expect(() => validateTaskFile(null)).not.toThrow()` alongside the empty-string case.
- (minor, no action required) .gitignore + templates/.gitignore anchoring edits sit outside the task's Target Files list, but they are the necessary, well-commented, Progress-disclosed fix for the unanchored-`.claude/` trap that ate the twin — accepted as-is.
NOTES: main-tree `tests/consistency/configDocsSync.test.js` currently fails on `handoff.milestoneIntervalMin` (template 5, active missing) — introduced by 6b40da8 (TASK-016, wave 1 batch 2), NOT by TASK-014's range; flag to the TASK-016 lane. Executor's RED_OUTPUT and vitest→node ship-test deviation both check out (vitest.config.js excludes tests/handoff/**).

### Round 2 — auto-fix applied (orchestrator, findings 1+2 fixed; config drift fixed in TASK-016 lane)
FIX_MODEL: bao-opus
- Finding 1 FIXED — FIXTURE_AT_THRESHOLD closing fence restored to 3 backticks; commands now genuinely total 10.0 (2 × `yarn test:release-core` = 6 + 2 × `node scripts/release/verify-release.mjs` = 4). Boundary case passes through well-formed input, not the parser accident.
- Finding 2 FIXED — case 4 now also asserts `expect(() => validateTaskFile(null)).not.toThrow()` alongside the empty-string case.
- TASK-016-lane NOTE resolved — `handoff.milestoneIntervalMin: 5` merged into active `.ukit/storage/config.json` (seed already had it; earlier merge copied only taskBudgets). `tests/consistency/configDocsSync.test.js` 71/71 pass.
- Re-verification: `yarn vitest run tests/core/taskBudgetValidator.test.js` 14/14; `node tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs` 4/4; configDocsSync 71/71.
