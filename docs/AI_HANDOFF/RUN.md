Command: handoff-fullstack
Goal: C14 — fix the EXACT silent-stop defect: execution-ledger.mjs stop_hook_active valve releases a reentrant stop with no decision/reason while completion evidence is missing (session idles until user types "tiep"). Fix-only; no drive-by changes.
Base: main
Phase: I3
Cursor: plan committed ba22e41 (P2.5 Approved round 1) — wave 1 batch 1 running: TASK-020 executor in .worktrees/task-020
Next: on TASK-020 report → 3c copy-back, wave commit, then wave 2 = TASK-021
