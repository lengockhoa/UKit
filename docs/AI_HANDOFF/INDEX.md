# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

## Cycle 7 — active (handoff pipeline wall-clock)

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | Worktree early-exit guard for the two node-spawning hooks | high | M | done | claude-code | claude-opus-5 | tasks/TASK-001.md |
| TASK-002 | Deterministic worktree provisioner | high | M | done | claude-code | claude-opus-5 | tasks/TASK-002.md |
| TASK-003 | Dependency-aware test-selection policy (docs + agents) | high | M | done | claude-code | claude-opus-5 | tasks/TASK-003.md |
| TASK-004 | Measure parallel-agent capacity on this machine | medium | M | blocked | claude-code | - | tasks/TASK-004.md |
| TASK-005 | Wire provisioning, wave-boundary full suite, measured agent count | high | L | ready | - | - | tasks/TASK-005.md |

Dependencies: TASK-001/002/003/004 = `none` (wave 1, parallel).
TASK-005 depends on TASK-002 + TASK-003 + TASK-004 (wave 2).

## Previous cycles

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-007..008 (C6) | vision gate false-positive deadlock (`unicMode` detection + router remedy) | high | M | done | claude-code | claude-opus-5 | archive/cycle-6/ |
| TASK-001..006 (C5) | core install/uninstall pipeline correctness audit | high/medium/low | S/M | done | - | claude-opus-5 / claude-sonnet-5 | archive/cycle-5/ |
| TASK-001..010 (C4) | `unic-vision` enforced image lane + UNIC 4-model orchestration (10 tasks) | high | — | done | claude-code | claude-opus-5 | archive/cycle-4/ |
| TASK-001 (C3) | Add modelTier to contracts + modelTiers resolver map (config) | high | M | done | claude-code | claude-opus-4-8 | — |
| TASK-002 (C3) | Add escalation config block + document 3-tier routing in CLAUDE.md | high | S | done | claude-code | claude-opus-4-8 | — |
| TASK-003 (C3) | Emit modelTier from route-task.mjs based on selected contract | high | M | done | claude-code | claude-opus-4-8 | — |
| TASK-001 (C2) | Tighten thresholds + cumulative session pressure (source) | high | M | done | claude-code | claude-opus-4-8 | — |
| TASK-002 (C2) | Mirror threshold logic into runtime hook (parity) | high | S | done | claude-code | claude-opus-4-8 | — |
| TASK-003 (C2) | Ship tightened compact defaults in config | high | S | done | claude-code | claude-opus-4-8 | — |
| TASK-004 (C2) | Bump version to 1.6.0 | medium | S | done | claude-code | claude-opus-4-8 | — |

Updated: 2026-08-18 (C7 wave 1 reviewed. Three `code-reviewer` agents on claude-opus-5 (executor was unic-code/claude-sonnet — isolation held) returned `changes_requested` on all of TASK-001/002/003 with verification re-run PASS; one auto-fix round (commit 6f72c09) cleared every finding and the re-review returned `approved_minor` across the board. Findings fixed: the worktree guard spawned `node -e` unconditionally (+131% per hook call, more than it saved) — now gated behind a bash `case` pre-check; the provisioner left `node_modules` visible as untracked (symlink, so `.gitignore`'s `node_modules/` never matched) and its `cpSync` overwrote `.claude/commands/ukit/handoff-fullstack.md`, the one git-tracked file under `.claude/`; and `code-reviewer.md` cited a wave-boundary full-suite regression net that RULES.md never actually contained — now written into both RULES.md mirrors with a regression test. Cycle-boundary full suite 875/875 green after raising the packed-artifact budget, which the new module pushed 3,206 bytes over. TASK-004 stays `blocked` on environment, not code; TASK-005 (wave 2) still `ready`, held on TASK-004's measurement.)

Updated: 2026-08-18 (C7 plan reconciled for handoff to a fresh executor. WS5/E5 — `compact.hardCapTokens` 160000 → 220000 plus `CLAUDE_CODE_AUTO_COMPACT_WINDOW` 150000 → 180000 — was applied directly on `main` out of cycle at the human's request, full suite green 874/874. TASK-005 therefore drops E5 as work and keeps it as regression guards (cases 12–17, GREEN on arrival); it is now four edits E1–E4 and 17 cases, and no longer edits `RULES.md` or any `compact.*` key. PLAN §2 WS5 row, §3 D8, §4 test plan, §6 A17/A18 and the self-audit were corrected to match — the earlier "the window is 200k so the cap is inert" premise is retracted; the human's models are mostly 256k. Task count unchanged at 5, all still `ready`, wave shape unchanged.)

Updated: 2026-08-17 (C7 revision pass: all 9 Round-1 review findings applied to TASK-001/002/003/004/005; new edit E5 — `compact.hardCapTokens` 160000 → 220000 — folded into TASK-005 rather than a TASK-006, since TASK-005 already solely owns both `config.json` files at wave 2. Task count unchanged at 5, all still `ready`, wave shape unchanged. Previous entries below.)

Updated: 2026-08-17 (Cycle 7 planned: 5 tasks, all `ready`.)

Updated: 2026-08-10 (Clear Handoff run: Cycle 6 archived to `archive/cycle-6/`; Cycle 5 was already `done` and sitting unarchived past the 80-line task-file budget, archived to `archive/cycle-5/` in the same pass. `tasks/` now holds only `_TEMPLATE.md`. No active cycle.)
