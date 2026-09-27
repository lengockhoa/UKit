Command: handoff-fullstack
Goal: Research pstack mechanisms vs UKit current source; produce gap analysis, architecture spec, roadmap, executable task backlog (docs only, no product code changes).
Base: main
Phase: P2.5
Cursor: planning done — SPEC.md (15 sections, FR-001..008) + PLAN.md (6 sections + override + footer) + TASK-001..008 written & validated; INDEX 8×ready; ACTIVE planning_done
Next: independent plan review — spawn code-reviewer with REVIEW_TARGET_TYPE=plan on docs/AI_HANDOFF/PLAN.md + SPEC.md + tasks/
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
