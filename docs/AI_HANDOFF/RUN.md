Command: handoff-fullstack
Goal: Ship all remaining pstack work — M04.1 compact resumable state, M04.2 candidate learning/delta overlays, M05.2 rescope remainder, M06.1/M06.2 experiments, and M07 UNIC Decision Agent implemented for real against the existing UNIC Laya typed-decision API (unic-decision/laya-multilingual via OpenAI-compatible /v1/chat/completions on the UNIC gateway) — superseding the deterministic decision-table-v2 cut; user decisions 2026-09-23
Base: main
Phase: R2
Cursor: I4 done — INDEX 12×pending_review verified, worktrees clean, branches clean; review range = 96d5e430..HEAD (6 wave commits)
Next: R2–R4 — code-reviewer per pending_review task, batches of 2 (maxParallelAgents=2): batch1 TASK-001+002
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
