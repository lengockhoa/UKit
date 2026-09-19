# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | done | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

Cycle: C29 (planned) — last completed: C28 (see `archive/cycle-28/`)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-213 | Benchmark scorecard aggregation (runGold `summarizeResults` + `--json` output) | P3 | M | ready | - | - | tasks/TASK-213.md |
| TASK-214 | Path-scoped instruction rules (`paths:` glob field + `rulesForPath`/`matchPathScope`) | P3 | M | ready | - | - | tasks/TASK-214.md |
| TASK-215 | Dead-doc detection (`dead-docs` warning check in docContracts.js + link-index helpers) | P3 | M | ready | - | - | tasks/TASK-215.md |
| TASK-216 | Archive suggestions (`archive-suggestions` check: unreferenced + over-budget + stale mtime) | P3 | M | ready | - | - | tasks/TASK-216.md |
| TASK-217 | Budget revisit + core.md shrink to ≤158 (renders regenerated, budgets recalibrated) | P3 | L | ready | - | - | tasks/TASK-217.md |

Dependency waves (no two same-wave tasks share a Target File — verified vs sources 2026-09-19):

- Wave 0: TASK-213 (`scripts/bench/runGold.mjs`, `tests/scripts/benchSkeleton.test.js`), TASK-214 (`manifests/instructionRules.yaml`, `tests/consistency/instructionRules.test.js`, `tests/consistency/helpers/semanticParity.js`), TASK-217 (`templates/instructions/core.md`, `manifests/documentation.yaml`, rendered outputs via `yarn docs:render`) — disjoint file sets
- Wave 1: TASK-215 then TASK-216 — sequential, not parallel: both own `src/core/docContracts.js` + `tests/consistency/docContracts.test.js`; TASK-216 declares `Dependencies: TASK-215` and consumes its exported `collectScannableDocs`/`computeInboundLinkIndex` helpers

## Queued future cycles (per roadmap §9 — next cycle starts here)

| ID group | Items | Depends on |
|---|---|---|
| CI-301..305 (P2/P3 — Code Intel scale) | CI-301 embeddings/vector lane (optional dep strategy decided then); CI-302 procedural fingerprints + analogy real lane; CI-303 co-change mining from git history; CI-304 file/symbol summaries (L3+ detail); CI-305 SCIP/PDG or multi-repo graph (revisit SQLite decision) | C27 + two stable release cycles; benchmark corpus growth from `scripts/bench/` (TASK-213 scorecard is the baseline gate) |

## Carried follow-ups from C25/C26 reviews (P3, non-blocking)

Folded into C28/C29:
- `ruleCoverageReport` silent-skip → TASK-209 (shipped C28)
- `docArchiveLinks.test.js` unreachable `liveAlias` branch → TASK-211 (shipped C28)
- Executor Report header requirement → TASK-209 (shipped C28)
- `instructionRender.test.js` hardcoded PROMPT_CACHING floor → TASK-212 (shipped C28)
- `templates/instructions/core.md` 210 vs 160 overage → **TASK-217 this cycle** (resolve by shrinking, per C28 SPEC §14 deferral)

Still open (not C29):
- UKIT_INTERNALS has no pointer from `.omp/RULES.md` (intentional — marker-free budget)
- C26 deferred: v1 `records.json`-existence migration trigger fragility; `runProjectHygiene` v2 branch; `--budget 0` handling

Updated: 2026-09-19 (C29 planned — 5 task files created, status `ready`, wave 0: {213,214,217}, wave 1: {215→216 sequential}; CI-3xx stays queued)
