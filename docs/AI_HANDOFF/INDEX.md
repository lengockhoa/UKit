# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | done | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

Cycle: none — last completed: C30 (see `archive/cycle-30/`; released 2.6.9) (see `archive/cycle-29/`)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-218 | Dep-free embedding/vector lane (CI-301) | P2 | M | done | code-reviewer | code-reviewer | tasks/TASK-218.md |
| TASK-219 | Procedural fingerprints + analogy lane (CI-302) | P2 | M | done | code-reviewer | code-reviewer | tasks/TASK-219.md |
| TASK-220 | Co-change mining from git history (CI-303) | P2 | M | done | code-reviewer | code-reviewer | tasks/TASK-220.md |
| TASK-221 | File/symbol summaries, L3 detail (CI-304) | P3 | M | done | code-reviewer | code-reviewer | tasks/TASK-221.md |
| TASK-222 | Graph contract + JSON store + C30 config batch (CI-305) | P3 | L | done | code-reviewer | code-reviewer | tasks/TASK-222.md |

Dependency waves (no two same-wave tasks share a Target File — verified vs sources 2026-09-19):

- Wave 0: TASK-218 (`vectorProvider.js`, `retriever.js`, `tests/core/vectorProvider.test.js`, `tests/core/retrieverRrf.test.js`), TASK-219 (`analogy.js`, `compiler.js`, `tests/core/analogy.test.js`, `tests/core/codeintel.test.js`), TASK-220 (`cochange.js`, `impact.js`, `src/index/paths.js` cochange key, `tests/core/cochange.test.js`, `tests/core/impact.test.js`) — disjoint file sets
- Wave 1: TASK-221 (`summaries.js`, `compiler.js` L3, `packet.js`, `tests/core/summaries.test.js`, `tests/core/codeintel.test.js`, `tests/core/contextPacket.test.js`) then TASK-222 (`graph.js`, `src/index/paths.js` codegraph key, `runtimeConfig.js`, `templates/ukit/storage/config.json`, `tests/core/graphStore.test.js`, `runtimeConfig*` tests) — sequential via shared files? No: 221 vs 222 are disjoint (221: compiler/packet/summaries; 222: paths/runtimeConfig/graph) → wave 1 may run both; hard deps: 221 after 219 (`compiler.js`), 222 after 220 (`paths.js`)

## Queued future cycles

(none — CI-301..305 was the last queued group)

## Carried follow-ups (P3, non-blocking, not C30)

- UKIT_INTERNALS has no pointer from `.omp/RULES.md` (intentional — marker-free budget)
- C26 deferred: v1 `records.json`-existence migration trigger fragility; `runProjectHygiene` v2 branch; `--budget 0` handling

Updated: 2026-09-19 (C30 planned — 5 task files created, status `ready`, wave 0: {218,219,220}, wave 1: {221,222}; queued groups now empty)
