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
