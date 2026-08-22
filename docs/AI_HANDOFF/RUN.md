Command: handoff-fullstack
Goal: Ship a full-parity omp (Oh My Pi) adapter for UKit and remove the Antigravity adapter completely.
Base: main
Phase: I3
Cursor: TASK-008 DONE (11/11 cases). Fixed two real product defects it caught: .claude/agents/code-reviewer.md had no manifest item (never installed, pre-existing) and .antigravity/ was missing from AUTO_PRUNE_OBSOLETE_PREFIXES (stale links dangled forever). yarn test 1056/1056, yarn test:artifact 7/7, yarn release:verify green.
Next: commit wave 3 -> TASK-009 (docs + package metadata) + version bump to 2.2.1 per user instruction -> I4 -> Phase 4 review
