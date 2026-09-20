# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | done | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

Cycle: C31 — Project-Learning / Self-Improvement phase 1 (SI-101..103 + HK-401) — spec derived in-repo (consultant spec absent); last completed: C30 (`archive/cycle-30/`; released 2.6.9)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-223 | PreToolUse "ask" decision dead under Claude Code (HK-401) | P2 | M | pending_review | - | - | tasks/TASK-223.md |
| TASK-224 | Router v2-memory lane: listMemoryItems reads records.json (SI-101) | P2 | M | pending_review | - | - | tasks/TASK-224.md |
| TASK-225 | Route-outcome join + `ukit metrics` roll-up (SI-102a/c) | P2 | M | pending_review | - | - | tasks/TASK-225.md |
| TASK-226 | Failure-pattern mining over exec-ledger receipts (SI-102b) | P3 | M | pending_review | - | - | tasks/TASK-226.md |

Dependency waves (no two same-wave tasks share a Target File — verified vs sources 2026-09-20; maxParallelAgents=2):

- Wave 0: TASK-223 (`.claude/ukit/runtime/hook-input.sh`, `hook-chain-runner.mjs`, `.claude/hooks/{block-dangerous,protect-files,context-hardcap-gate,sensitive-data-guard}.sh` + `templates/` mirrors, `tests/hooks/`), TASK-224 (`.claude/ukit/index/route-task.mjs`, `templates/.claude/ukit/index/route-task.mjs`, `tests/handoff/cycle31/route-memory-v2.test.mjs`) — disjoint file sets
- Wave 1: TASK-225 (`src/diagnostics/routeOutcomes.js`, `src/cli/commands/metrics.js`, `src/cli/index.js`, `tests/core/routeOutcomes.test.js`, `tests/cli/metricsCommand.test.js`), TASK-226 (`src/diagnostics/failurePatterns.js`, `tests/core/failurePatterns.test.js`) — disjoint; metrics→failurePatterns edge is interface-only (lazy import + degrade, SPEC §6)

## Queued future cycles

- (none — HK-401 folded into C31 as TASK-223)

## Carried follow-ups (P3, non-blocking, not C31)

- UKIT_INTERNALS has no pointer from `.omp/RULES.md` (intentional — marker-free budget)
- C26 deferred: v1 `records.json`-existence migration trigger fragility; `runProjectHygiene` v2 branch; `--budget 0` handling
- Self-improvement roadmap phases 2-4 (SPEC §1): feedback labeling, skill effectiveness, memory promotion lanes, weight/tier tuning

Updated: 2026-09-20 (C31 planned — 4 task files, all `ready`; wave 0: {223,224}, wave 1: {225,226}; spec derived from audit + sources, consultant spec absent)
