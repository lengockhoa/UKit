# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

## Cycle 9 — omp sessions stop silently mid-task

Plan: `PLAN.md` (**final** — 2 review rounds, loop cap reached, round 2 findings applied directly)
· Base: `main` · Waves are inferred from each task's `Dependencies` field.

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | Completion gate: cover `map-impact`, and never cap out silently | high | M | done | claude-code | claude-opus-5 | tasks/TASK-001.md |
| TASK-002 | Post-compact resume must reach the running turn, not only the next user turn | high | S | done | claude-code | claude-opus-5 | tasks/TASK-002.md |
| TASK-003 | Sticky rule: ending a turn with no output is a defect | medium | S | done | claude-code | claude-opus-5 | tasks/TASK-003.md |
| TASK-004 | Give the omp bridge a visible channel, and use it on every unfinished stop | high | M | done | claude-code | claude-opus-5 | tasks/TASK-004.md |
| TASK-005 | Release record: changelog, worklog, status, version bump | medium | S | done | claude-code | claude-opus-5 | tasks/TASK-005.md |

Dependency graph:

```
TASK-001 ─┬─► TASK-004 ─► TASK-005
TASK-002 ─┘
TASK-003 (independent)
```

Waves: **1** = TASK-001, 002, 003 (3 parallel) · **2** = TASK-004 · **3** = TASK-005.

File ownership per wave — no wave contains two tasks touching one file:

| wave | task | owns |
|---|---|---|
| 1 | TASK-001 | `templates/.claude/ukit/runtime/execution-ledger.mjs`, `tests/hooks/executionLedgerCli.test.js` |
| 1 | TASK-002 | `templates/.omp/hooks/pre/ukit-bridge.js`, `tests/hooks/ompHookBridge.test.js` |
| 1 | TASK-003 | `templates/.omp/RULES.md`, `tests/consistency/ompContextLayer.test.js` |
| 2 | TASK-004 | `templates/.omp/hooks/pre/ukit-bridge.js`, `tests/hooks/ompHookBridge.test.js` (handed over from TASK-002) |
| 3 | TASK-005 | `package.json`, `CHANGELOG.md`, `docs/WORKLOG.md`, `docs/STATUS.md`, `tests/core/packageVersion.test.js`, `tests/integration/packageArtifact.test.js` |

## Previous cycles

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001..009 (C8) | omp (Oh My Pi) adapter + Antigravity removal | high/medium | S/M/L | done (9/9, shipped as v2.2.1) | claude-code | claude-sonnet-5 | archive/cycle-8/ |
| TASK-001..005 (C7) | handoff wall-clock — worktree hook early-exit, provisioner, test-selection policy | high/medium | M/L | cleared (3 done, 1 blocked, 1 unrun) | claude-code | claude-opus-5 | archive/cycle-7/ |
| TASK-007..008 (C6) | vision gate false-positive deadlock (`unicMode` detection + router remedy) | high | M | done | claude-code | claude-opus-5 | archive/cycle-6/ |
| TASK-001..006 (C5) | core install/uninstall pipeline correctness audit | high/medium/low | S/M | done | - | claude-opus-5 / claude-sonnet-5 | archive/cycle-5/ |
| TASK-001..010 (C4) | `unic-vision` enforced image lane + UNIC 4-model orchestration (10 tasks) | high | — | done | claude-code | claude-opus-5 | pruned — see HISTORY.md |

Updated: 2026-08-29 (Cycle 9 planned; plan final after 2 review rounds. TASK-001 now carries 9 test
cases and TASK-004 nine as well — both gained a real-temp-root case proving their own caller
persists the `notified` flag, which is the one defect the review loop found and the one an
injected-ledger test could never catch. Cycle 8's `PLAN.md` and nine task files archived to
`archive/cycle-8/`. `archive/` is now at 4 cycles, one over the 3-cycle budget in RULES.md §182:
pruning `cycle-5` was attempted and reverted because deleting under `docs/AI_HANDOFF/archive/`
trips `tests/consistency/ompDocsSync.test.js`'s frozen-history guard, which only tolerates
additions. The budget rule and that guard are in direct conflict; leaving the extra cycle in place
is the harmless side of it. Worth resolving in a later cycle, not this one.)
