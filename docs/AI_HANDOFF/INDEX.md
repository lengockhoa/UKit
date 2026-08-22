# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

## Cycle 8 — omp (Oh My Pi) adapter + Antigravity removal

Plan: `PLAN.md` · Base: `main` · Waves are inferred from each task's `Dependencies` field.

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | Remove the Antigravity adapter (keep legacy cleanup) | high | L | done | claude-code | claude-sonnet-5 | tasks/TASK-001.md |
| TASK-002 | Agent differential analysis + port all 6 agents to `.omp/agents/` | high | L | done | claude-code | claude-sonnet-5 | tasks/TASK-002.md |
| TASK-003 | omp context layer: `AGENTS.md`, `RULES.md`, `config.yml` (+ compact window, `memory.backend`) | high | M | done | claude-code | claude-sonnet-5 | tasks/TASK-003.md |
| TASK-004 | omp hook bridge (incl. compaction lane) + omp-aware UNIC gateway detection | high | L | done | claude-code | claude-sonnet-5 | tasks/TASK-004.md |
| TASK-005 | `/ukit:*` command cross-runtime parity (Claude Code + omp) | high | M | done | claude-code | claude-sonnet-5 | tasks/TASK-005.md |
| TASK-006 | Register the omp adapter (CLI + manifest + README) | high | M | done | claude-code | claude-sonnet-5 | tasks/TASK-006.md |
| TASK-007 | omp lifecycle wiring: gitignore, uninstall, status, TCC, runtime config, routing, compact target | high | M | done | claude-code | claude-sonnet-5 | tasks/TASK-007.md |
| TASK-008 | End-to-end install/uninstall integration for the omp adapter | high | M | done | claude-code | claude-sonnet-5 | tasks/TASK-008.md |
| TASK-009 | Documentation + package metadata for omp / Antigravity removal | medium | S | done | claude-code | claude-sonnet-5 | tasks/TASK-009.md |

Dependency graph:

```
TASK-001 ─┬─────────────────────► TASK-006 ─┬─► TASK-008 ─► TASK-009
          └─────────────────────► TASK-007 ─┤
TASK-002 ───────────────────────► TASK-006  │
TASK-003 ───────────────────────► TASK-006  │
TASK-004 ───────────────────────► TASK-006  │
TASK-005 ───────────────────────────────────┘
```

Waves: **1** = TASK-001, 002, 003, 004, 005 (5 parallel) · **2** = TASK-006, 007 (2 parallel) ·
**3** = TASK-008 · **4** = TASK-009.

Amended 2026-08-22 (auto-compact parity, PLAN.md §2 Component C / §3 D11–D14). The amendment is
additive: TASK-003 gained `memory.backend` + the auto-compact window in its own `config.yml`,
TASK-004 gained the compaction-lane test coverage in its own bridge, TASK-007 gained the fourth
`compact.agentContext` target in `src/core/runtimeConfig.js` plus both `config.json` copies. No file
gained a second owner, no `Dependencies` field changed, and the wave structure above is unchanged.

Amended again 2026-08-22 (UNIC model naming survives the omp port, PLAN.md §3 D15). This amendment
adds **no new target file to any task** — it only constrains files TASK-002/003/004 already own:
TASK-002 case 9 (no vendor model name where a `@role` alias belongs), TASK-003 cases 11–12
(`modelRoles` ships UNIC names; documented non-UNIC values sourced from `orchestration.modelTiers`),
TASK-004 case 13 (inconclusive gateway detection resolves to UNIC — the fail-safe direction).
Declared-target sets re-checked programmatically: **0 collisions in every wave.**

## Previous cycles

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001..005 (C7) | handoff wall-clock — worktree hook early-exit, provisioner, test-selection policy | high/medium | M/L | cleared (3 done, 1 blocked, 1 unrun) | claude-code | claude-opus-5 | archive/cycle-7/ |
| TASK-007..008 (C6) | vision gate false-positive deadlock (`unicMode` detection + router remedy) | high | M | done | claude-code | claude-opus-5 | archive/cycle-6/ |
| TASK-001..006 (C5) | core install/uninstall pipeline correctness audit | high/medium/low | S/M | done | - | claude-opus-5 / claude-sonnet-5 | archive/cycle-5/ |
| TASK-001..010 (C4) | `unic-vision` enforced image lane + UNIC 4-model orchestration (10 tasks) | high | — | done | claude-code | claude-opus-5 | pruned — see HISTORY.md |

Updated: 2026-08-18 (Clear Handoff run: Cycle 7 cleared before completion and archived to `archive/cycle-7/` with a SUMMARY of what shipped and what did not — TASK-001/002/003 done, reviewed and pushed; TASK-004 blocked on box load; TASK-005 never run. `archive/` was over its 3-cycle budget, so the oldest (`cycle-4`) was pruned and summarised into HISTORY.md. `tasks/` now holds only `_TEMPLATE.md`. No active cycle. No handoff worktrees or branches existed to remove.)
