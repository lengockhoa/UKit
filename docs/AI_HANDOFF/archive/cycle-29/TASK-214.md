# TASK-214 — Path-scoped instruction rules (DOC-302)

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-003, §FR-004
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Give `manifests/instructionRules.yaml` an optional `paths: [glob]` field (rules that apply to work under repo path globs, e.g. handoff rules → `docs/AI_HANDOFF/**`), validated by `validateRules`, plus a pure matcher `matchPathScope`/`rulesForPath` in `semanticParity.js`. Metadata + matcher only — no router wiring this cycle.

## Target Files

- `manifests/instructionRules.yaml` — schema doc comment for `paths`; seed `paths: [docs/AI_HANDOFF/**]` on HAND-01 and HAND-02 (executor may add more only if genuinely path-scoped).
- `tests/consistency/helpers/semanticParity.js` — add `matchPathScope(pattern, relPath)` + `rulesForPath(rules, relPath)`; `ruleCoverageReport` unchanged.
- `tests/consistency/instructionRules.test.js` — `paths` schema-validation cases + matcher cases.

## Progress

(planner: executor appends milestone entries per RULES.md)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `matchPathScope('docs/AI_HANDOFF/**', 'docs/AI_HANDOFF/tasks/TASK-1.md')` → true; `'src/x.js'` → false | boolean per case | pure fn calls |
| 2 | edge | glob edge kinds: `*` single-segment must NOT cross `/` (`a/*/c` vs `a/b/d/c` false); `?` matches exactly one char | expected booleans per pattern/path pair | fixture table incl. `**` at start/end, `?`, trailing `**` |
| 3 | edge | `paths` schema violations: non-array, empty string, `..`, leading `/`, backslash, non-string item → each rejected by `validateRules` | problem strings naming the rule id | manifest fixture objects |
| 4 | unit | `rulesForPath(rules, 'docs/AI_HANDOFF/INDEX.md')` returns HAND-01/HAND-02; file-scoped-only rules (no `paths`) never returned | subset filter correct | real manifest via `loadInstructionRules` + one synthetic rule without `paths` |
| 5 | regression | existing rules without `paths` still validate clean; real manifest passes `validateRules` with `paths` present | `validateRules(realManifest, {})` = `[]` | real `manifests/instructionRules.yaml` |

## Test Files

- `tests/consistency/instructionRules.test.js` — all cases above.

## Verification Commands

```bash
yarn test tests/consistency/instructionRules.test.js tests/consistency/contextDocsParity.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `paths` is optional — every existing rule without it stays valid; no marker/anchor behavior change (`ruleCoverageReport` untouched).
- [ ] Glob matcher is local (no new dep): `**` any-depth, `*` one segment, `?` one char; repo-relative `/`-separated paths.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — reads the existing manifest shape only.
- Produces: `matchPathScope(pattern: string, relPath: string) → boolean`; `rulesForPath(rules: Rule[], relPath: string) → Rule[]` (returns only rules whose `paths` matches; rules lacking `paths` are never returned). Future router/doc tooling consumes these; nothing in-cycle does.

---

## Discussion

(chưa có comment)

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

- EXECUTOR_TOOL: Claude Code (handoff-fullstack executor lane)
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: (none — direct execution)
- RED_OUTPUT (fresh run before implementation):
  ```
  FAIL  tests/consistency/instructionRules.test.js > path-scoped rules — DOC-302 (FR-003/FR-004) > matchPathScope: glob edges …
  TypeError: matchPathScope is not a function
  FAIL  … > rulesForPath returns rules whose paths match; rules without paths are never returned
  TypeError: rulesForPath is not a function
  Tests  3 failed | 10 passed (13)
  ```
- Verification (fresh run after GREEN):
  ```
  vitest run tests/consistency/instructionRules.test.js tests/consistency/contextDocsParity.test.js
  ✓ tests/consistency/instructionRules.test.js (13 tests)
  ✓ tests/consistency/contextDocsParity.test.js (19 tests)
  Test Files  2 passed (2) · Tests  32 passed (32)
  ```
- Files changed:
  - `manifests/instructionRules.yaml` — schema doc comment for optional `paths`; seeded `paths: [docs/AI_HANDOFF/**]` on HAND-01 + HAND-02 (no other rule was genuinely path-scoped — audit done).
  - `tests/consistency/helpers/semanticParity.js` — added `matchPathScope(pattern, relPath)` (local glob engine: `**` any depth incl. zero, `*` one segment, `?` one char; no deps) + `rulesForPath(rules, relPath)` (rules without `paths` never returned). `ruleCoverageReport` untouched.
  - `tests/consistency/instructionRules.test.js` — `validateRules` gained `paths` validation (non-array/empty, empty/non-string items, `..`, leading `/`, backslash — each message names the rule id); new `describe` block with 5 tests covering all §Test Cases rows.
- Deviations / notes:
  - First verification run showed `contextDocsParity.test.js` failing with drift `['CLAUDE.md','AGENTS.md']` — reproduced on clean tree (git stash): root CLAUDE.md/AGENTS.md are gitignored dev mirrors absent in a fresh worktree. Resolved by running `node scripts/docs/render-instructions.mjs --write` in the worktree (regenerated all 5 outputs); `git status` shows zero tracked rendered-file diffs, so no unrelated change was introduced.
  - `yarn test` not run inside worktree (no node_modules in worktree); vitest invoked via main-repo binary per task instructions.
- Milestones: RED test authored → RED confirmed (3 failures) → matcher + schema + manifest seeded → verification green (32/32).

## Reviewer Verdict

- REVIEWER_MODEL: claude-opus-4 — different model than executor (claude-sonnet-4-6)
- Verdict: `approved`
- Date: 2026-09-19 | Reviewed on main @ 285cbb6

### Verification (fresh re-runs on main)

- `yarn test tests/consistency/instructionRules.test.js tests/consistency/contextDocsParity.test.js` → 32/32 PASS.
- Full `yarn test tests/consistency/` → 446/446 PASS (regression net).
- Manifest diff verified: `paths` schema doc comment present; `paths: [docs/AI_HANDOFF/**]` seeded on HAND-01 + HAND-02 only; real manifest validates clean.

### Findings

- FR-003 conformant: `validateRules` rejects non-array/empty list, empty/non-string items, `..`, leading `/`, backslash — each problem message names the rule id (test at instructionRules.test.js:282).
- FR-004 conformant: `matchPathScope`/`rulesForPath` exported from `semanticParity.js`; local glob engine with `**` any-depth incl. zero, `*` single-segment, `?` one char; rules without `paths` never returned; `ruleCoverageReport` untouched (marker coverage semantics unchanged).
- Glob engine review: `**` mid-pattern (`a/**/b`), leading (`**/x`), trailing (`a/**`), bare `**` all handled correctly; special chars escaped before glob-char expansion; `a/**` does not match bare `a` (standard glob semantics).
- Minor (non-blocking): `matchPathScope` returns `false` (not throw) on non-string args — lenient but consistent with pure-helper contract.
- No new deps; no unrelated changes (executor's worktree render note verified: zero tracked rendered diffs attributable to this task).
