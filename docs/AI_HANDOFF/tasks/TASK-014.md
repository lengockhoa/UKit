# TASK-014 — Audit: test suite health

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002 (e,f), FR-003; §6 row TASK-014
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the test suite itself — `tests/**` (~300 files, EXCLUDING `tests/audit/**`
which is created+owned by TASK-001..013), `vitest.config.js` excludes,
`package.json` test scripts, `.cache/index/tests-map.json` coverage — for orphaned
suites never run by any script, stale/skipped tests masking defects, fixtures
referencing dead paths, tests-map coverage gaps, and duplicate/tautological tests;
fix real defects (wire orphans, repair stale tests, close map gaps).

## Target Files

- `tests/**` EXCLUDING `tests/audit/**` (those files are created+owned by TASK-001..013), `vitest.config.js`, `package.json` — audit scope; `package.json` edits limited to the `scripts` field only (version field belongs to TASK-015). `.cache/index/tests-map.json` is regenerated, not hand-edited.


## Progress

(planner note: append milestone entries per template contract)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | every `tests/**/*.test.{js,mjs}` file is collected by at least one runner (`yarn test` vitest set, `yarn test:handoff` node:test set, or an explicit spawn) — zero orphans | orphan list empty | glob all test files vs vitest include/exclude + handoff glob |
| 2 | edge (stale state) | no test file contains `.skip`/`xit`/`describe.skip`/`it.skip`/`test.todo` left over from a dead session — each skip either removed or carries a dated reason comment | zero unjustified skips | grep over `tests/**` |
| 3 | edge (boundary) | `tests-map.json` covers every `src/**/*.js` file OR each uncovered file is a documented no-test case — no silent gaps | coverage report: covered or justified | map items vs `src/` glob |
| 4 | edge (malformed input) | `tests/fixtures/**` referenced paths exist; no fixture points at a renamed/deleted source file | zero dangling fixture references | fixture reference walk |
| 5 | regression | one test per defect fixed during audit | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/testHealth.test.js` — new file for cases 1–5 (meta-tests: they audit the suite, so they must not themselves be orphans).

## Verification Commands

```bash
yarn vitest run tests/audit/testHealth.test.js
yarn test:handoff
```

Lint/typecheck: none exists in `package.json` scripts (see PLAN §5).

## Acceptance Criteria

- [ ] Every `tests/` subdirectory audited; Executor Report lists findings per area.
- [ ] Mọi test ở §Test Cases PASS (fresh run output pasted).
- [ ] Orphan test files: zero, or each wired into a script / documented why excluded.
- [ ] `yarn test` + `yarn test:handoff` green after fixes.
- [ ] Each fixed defect has a RED→GREEN regression test.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `.cache/index/tests-map.json` (read-only; regenerate via `yarn index:build` if stale — do not hand-edit)
- Produces: `package.json` `scripts` field (test wiring only); `vitest.config.js` exclude list — both consumed by every other task's Verification Commands.

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
Precedent: HEAD commit wired 29 orphaned `node:test` suites into `test:handoff` —
verify none remain and no *new* orphans exist (e.g. `tests/audit/` itself must be
vitest-collected). `tests/fixtures/` contains `doc-benchmark` + `solution-discipline`
trees with repo-shaped fixtures — check they aren't stale after the `templates/` →
`template_project/` rename. Do NOT delete tests that pin real behavior; a failing
stale test is a finding, not trash.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
