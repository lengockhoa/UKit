# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | done | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

Cycle: C28 (planned) — last completed: C27 (see `archive/cycle-27/`)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-207 | Routing context-layer metadata (documentation.yaml context_layers + `docs=` route segment) | P2 | M | pending_review | - | - | tasks/TASK-207.md |
| TASK-208 | Host capability matrix with evidence states (hostCapabilities.yaml + HOST_CAPABILITY_MATRIX.md) | P2 | S | pending_review | - | - | tasks/TASK-208.md |
| TASK-209 | Doc contract validator (docContracts.js + ruleCoverageReport fail-closed + template header contract) | P2 | L | pending_review | - | - | tasks/TASK-209.md |
| TASK-210 | Doctor/release integration (`ukit doctor --docs` + verify-release doc step) | P2 | M | pending_review | - | - | tasks/TASK-210.md |
| TASK-211 | Bug-doc consolidation (BUGFIX/BUG_TEMPLATE/BUG_METRICS → BUG_INDEX.md + stubs) | P2 | M | pending_review | - | - | tasks/TASK-211.md |
| TASK-212 | PROMPT_CACHING split (vendor evidence → docs/research/) | P2 | M | pending_review | - | - | tasks/TASK-212.md |

Dependency waves (no two same-wave tasks share a Target File — verified vs sources 2026-09-19):

- Wave 0: TASK-209 (`docContracts.js` new, `semanticParity.js`, `contextDocsParity.test.js`, `docRegistry.test.js`, both `_TEMPLATE.md`), TASK-211 (`docs/BUG*.md`, `templates/docs/BUG*.md`, `docArchiveLinks.test.js`) — disjoint file sets
- Wave 1: TASK-207 (`documentation.yaml` sole owner — includes registry entries for 208/212's new files, `taskRouting.js`, `route-task.mjs` template+live, `taskRouting.test.js`, `UKIT_INTERNALS.md`), TASK-208 (`hostCapabilities.yaml`, `HOST_CAPABILITY_MATRIX.md`, `hostCapabilityMatrix.test.js`), TASK-212 (`docs/PROMPT_CACHING.md`, `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md`, `instructionRender.test.js`) — disjoint
- Wave 2: TASK-210 (`doctor.js`, `doctorCommand.test.js`, `verify-release.mjs`, `RELEASE_CHECKLIST.md` — dep: TASK-209 `runDocContractChecks`)

## Queued future cycles (per roadmap §9 — next cycle starts here)

| ID group | Items | Depends on |
|---|---|---|
| CI-301..305 (P2/P3 — Code Intel scale) | CI-301 embeddings/vector lane (optional dep strategy decided then); CI-302 procedural fingerprints + analogy real lane; CI-303 co-change mining from git history; CI-304 file/symbol summaries (L3+ detail); CI-305 SCIP/PDG or multi-repo graph (revisit SQLite decision) | C27 + two stable release cycles; benchmark corpus growth from `scripts/bench/` |
| DOC-301..305 (P3) | benchmark scorecard, path-scoped rules, dead-doc detection, archive suggestions, budget revisit (incl. `core.md` 210-line overage — deferred from C28, SPEC §14) | DOC-2xx (C28) + two release cycles |

## Carried follow-ups from C25/C26 reviews (P3, non-blocking)

Folded into C28:
- `ruleCoverageReport` silent-skip → TASK-209 (fail-closed `missingTargets`)
- `docArchiveLinks.test.js` unreachable `liveAlias` branch → TASK-211
- Executor Report header requirement → TASK-209 (`_TEMPLATE.md` ×2 + validator `templates` check)
- `instructionRender.test.js` hardcoded PROMPT_CACHING floor → TASK-212 (registry-derived)
- `templates/instructions/core.md` 210 vs 160 overage → **deferred to DOC-305** (explicit decision, SPEC §14)

Still open (not C28):
- UKIT_INTERNALS has no pointer from `.omp/RULES.md` (intentional — marker-free budget)
- C26 deferred: v1 `records.json`-existence migration trigger fragility; `runProjectHygiene` v2 branch; `--budget 0` handling

Updated: 2026-09-19 (C28 planned — 6 task files created, status `ready`, 3 waves; CI-3xx/DOC-3xx queued)
