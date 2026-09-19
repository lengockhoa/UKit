# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

Cycle: C26 (planning_done) — last completed: C25 (see `archive/cycle-25/`)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | Memory v2 record schema (records.js) | P0 | S | pending_review | - | - | tasks/TASK-001.md |
| TASK-002 | Memory v2 store + migration (storeV2.js, migrate.js, runtimePaths) | P0 | L | pending_review | - | - | tasks/TASK-002.md |
| TASK-003 | Context Packet v1 contract (packet.js) | P0 | S | pending_review | - | - | tasks/TASK-003.md |
| TASK-004 | Freshness identity layer (freshness.js) | P0 | M | pending_review | - | - | tasks/TASK-004.md |
| TASK-005 | Provider contracts + index-backed SyntaxProvider (providers.js) | P0 | M | pending_review | - | - | tasks/TASK-005.md |
| TASK-006 | Memory v2 retrieval + injection upgrade (retrieval.js) | P0 | M | pending_review | - | - | tasks/TASK-006.md |
| TASK-007 | Task Router v1 + config defaults (router.js, runtimeConfig) | P0 | M | pending_review | - | - | tasks/TASK-007.md |
| TASK-008 | Manifest scanner + hybrid retriever v1 (manifest.js, retriever.js) | P0 | M | pending_review | - | - | tasks/TASK-008.md |
| TASK-009 | Legacy store facade + `ukit memory v2` CLI (store.js, commands/memory.js) | P0 | M | pending_review | - | - | tasks/TASK-009.md |
| TASK-010 | Context Compiler v1: peek→expand→read (compiler.js) | P0 | L | pending_review | - | - | tasks/TASK-010.md |
| TASK-011 | CLI `ukit code` + `ukit index status|doctor` + bench skeleton | P0 | L | pending_review | - | - | tasks/TASK-011.md |

Dependency waves (no two same-wave tasks share a Target File):

- Wave 0: TASK-001, TASK-003, TASK-004, TASK-005, TASK-007
- Wave 1: TASK-002 (dep 001), TASK-006 (dep 001, 002 — lands after 002 within wave), TASK-008 (dep 003, 005)
- Wave 2: TASK-009 (dep 002, 006), TASK-010 (dep 003, 004, 007, 008), TASK-011 (dep 009, 010)

## Queued future cycles (per roadmap §9 — next cycle starts here)

| ID group | Items | Depends on |
|---|---|---|
| CI-201..206 (P1 — Code Intel depth) | CI-201 semantic provider real impl (LSP adapter over contract, still dep-light); CI-202 RRF hybrid rerank across retriever lanes; CI-203 impact/trace depth (2-hop+, call-graph edges); CI-204 incremental overlay + per-branch snapshot isolation in freshness layer; CI-205 stale hooks (post-edit memory/index invalidation triggers); CI-206 post-edit diagnostics feed into packet `next_actions` | C26 TASK-004/005/008/010 (contracts + retriever + compiler) |
| CI-301..305 (P2/P3 — Code Intel scale) | CI-301 embeddings/vector lane (optional dep strategy decided then); CI-302 procedural fingerprints + analogy real lane; CI-303 co-change mining from git history; CI-304 file/symbol summaries (L3+ detail); CI-305 SCIP/PDG or multi-repo graph (revisit SQLite decision) | CI-2xx + two stable release cycles; benchmark corpus growth from `scripts/bench/` |
| DOC-201..206 (P2) | routing context-layer metadata, host capability matrix, doc contract validator, doctor/release integration, bug-doc consolidation, PROMPT_CACHING split | DOC-101/102 (C25, done) |
| DOC-301..305 (P3) | benchmark scorecard, path-scoped rules, dead-doc detection, archive suggestions, budget revisit | DOC-2xx + two release cycles |

## Carried follow-ups from C25 reviews (P3, non-blocking — fold into DOC-2xx planning)

- `templates/instructions/core.md` is 210 lines vs the §9.2 ≤160 warning-only target — revisit at DOC-3xx budget revisit.
- `ruleCoverageReport` (tests/consistency/helpers/semanticParity.js) silently skips absent rendered targets — consider fail-closed on missing files.
- `instructionRender.test.js` has a hardcoded PROMPT_CACHING floor; UKIT_INTERNALS has no pointer from `.omp/RULES.md` (intentional — marker-free budget).
- `docArchiveLinks.test.js:64` has an unreachable `liveAlias` branch (cosmetic).
- Executor Report template should require the EXECUTOR_TOOL/MODEL/SUBAGENT/RED_OUTPUT header explicitly — TASK-007 needed a re-review after late amendment.

Updated: 2026-09-19 (C26 planned — 11 tasks ready, 3 waves; CI-2xx/CI-3xx queued)
