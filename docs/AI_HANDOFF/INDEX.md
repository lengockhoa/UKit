# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | done | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

Cycle: C27 (planned) — last completed: C26 (see `archive/cycle-26/`)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-201 | Semantic provider real impl (semanticProvider.js, dep-light degrade) | P1 | M | done | - | claude-reviewer | tasks/TASK-201.md |
| TASK-202 | RRF hybrid rerank across retriever lanes (retriever.js) | P1 | M | done | - | claude-reviewer | tasks/TASK-202.md |
| TASK-203 | Impact/trace depth 2-hop+ (impact.js) | P1 | M | done | - | claude-reviewer | tasks/TASK-203.md |
| TASK-204 | Incremental overlay + per-branch snapshot (freshness.js) | P1 | M | done | - | claude-reviewer | tasks/TASK-204.md |
| TASK-205 | Post-edit invalidation hooks (invalidation.js) | P1 | S | done | - | claude-reviewer | tasks/TASK-205.md |
| TASK-206 | Diagnostics → next_actions + CLI wiring (diagnostics.js, compiler.js, code.js) | P1 | M | done | - | claude-reviewer | tasks/TASK-206.md |

Dependency waves (no two same-wave tasks share a Target File — verified vs sources 2026-09-19):

- Wave 0: TASK-201 (`semanticProvider.js`), TASK-204 (`freshness.js`), TASK-205 (`invalidation.js`) — 204↔205 share only the `dirty.json` on-disk contract, no module imports
- Wave 1: TASK-202 (`retriever.js`), TASK-203 (`impact.js` — does NOT import retriever.js)
- Wave 2: TASK-206 (`diagnostics.js`, `compiler.js`, `packet.js`, `code.js`, `runtimeConfig.js`, template config — sole owner; dep 202, 203, 205)

## Queued future cycles (per roadmap §9 — next cycle starts here)

| ID group | Items | Depends on |
|---|---|---|
| CI-301..305 (P2/P3 — Code Intel scale) | CI-301 embeddings/vector lane (optional dep strategy decided then); CI-302 procedural fingerprints + analogy real lane; CI-303 co-change mining from git history; CI-304 file/symbol summaries (L3+ detail); CI-305 SCIP/PDG or multi-repo graph (revisit SQLite decision) | C27 + two stable release cycles; benchmark corpus growth from `scripts/bench/` |
| DOC-201..206 (P2) | routing context-layer metadata, host capability matrix, doc contract validator, doctor/release integration, bug-doc consolidation, PROMPT_CACHING split | DOC-101/102 (C25, done) |
| DOC-301..305 (P3) | benchmark scorecard, path-scoped rules, dead-doc detection, archive suggestions, budget revisit | DOC-2xx + two release cycles |

## Carried follow-ups from C25/C26 reviews (P3, non-blocking — fold into DOC-2xx planning)

- `templates/instructions/core.md` is 210 lines vs the §9.2 ≤160 warning-only target — revisit at DOC-3xx budget revisit.
- `ruleCoverageReport` (tests/consistency/helpers/semanticParity.js) silently skips absent rendered targets — consider fail-closed on missing files.
- `instructionRender.test.js` has a hardcoded PROMPT_CACHING floor; UKIT_INTERNALS has no pointer from `.omp/RULES.md` (intentional — marker-free budget).
- `docArchiveLinks.test.js:64` has an unreachable `liveAlias` branch (cosmetic).
- Executor Report template should require the EXECUTOR_TOOL/MODEL/SUBAGENT/RED_OUTPUT header explicitly.
- C26 deferred: v1 `records.json`-existence migration trigger fragility; `runProjectHygiene` v2 branch; `--budget 0` handling.

Updated: 2026-09-19 (C27 planned — 6 task files created, status `ready`, 3 waves; CI-3xx/DOC-2xx/3xx queued)
