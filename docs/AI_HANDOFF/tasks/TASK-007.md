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
