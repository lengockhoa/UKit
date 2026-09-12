Command: handoff-fullstack
Goal: C14 — fix the EXACT silent-stop defect: execution-ledger.mjs stop_hook_active valve releases a reentrant stop with no decision/reason while completion evidence is missing (session idles until user types "tiep"). Fix-only; no drive-by changes.
Base: main
Phase: P2.5
Cursor: P2 done — TASK-020 (delete valve, reentrant block + cap 7 visible message) + TASK-021 (release 2.3.19); wave 1 = 020, wave 2 = 021; validator ok 2/2
Next: P2.5 independent plan review (code-reviewer, REVIEW_TARGET_TYPE=plan)
