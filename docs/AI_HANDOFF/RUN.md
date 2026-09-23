Command: handoff-fullstack
Goal: Ship all remaining pstack work — M04.1 compact resumable state, M04.2 candidate learning/delta overlays, M05.2 rescope remainder, M06.1/M06.2 experiments, and M07 UNIC Decision Agent implemented for real against the existing UNIC Laya typed-decision API (unic-decision/laya-multilingual via OpenAI-compatible /v1/chat/completions on the UNIC gateway) — superseding the deterministic decision-table-v2 cut; user decisions 2026-09-23
Base: main
Phase: I3
Cursor: wave 1 done — TASK-001 PASS (config blocks; cherry-picked milestone commits after copy-back diff missed staged work — future copy-back must diff against base commit, not index); tests 76/76 green on main
Next: wave 2 batch 1 — worktrees + feature-implementers for TASK-002, TASK-006
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
