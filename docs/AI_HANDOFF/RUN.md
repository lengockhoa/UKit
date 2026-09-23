Command: handoff-fullstack
Goal: Ship all remaining pstack work — M04.1 compact resumable state, M04.2 candidate learning/delta overlays, M05.2 rescope remainder, M06.1/M06.2 experiments, and M07 UNIC Decision Agent implemented for real against the existing UNIC Laya typed-decision API (unic-decision/laya-multilingual via OpenAI-compatible /v1/chat/completions on the UNIC gateway) — superseding the deterministic decision-table-v2 cut; user decisions 2026-09-23
Base: main
Phase: I3
Cursor: wave 4 done — TASK-004 (shadow evaluator + route wiring + coverage guard) and TASK-005 (unic-decision CLI + shadow hook) PASS; allowlist extended for 2 new resolvers; 193 tests green
Next: wave 5 — worktree + feature-implementer for TASK-007 (resumable-run wiring)
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
