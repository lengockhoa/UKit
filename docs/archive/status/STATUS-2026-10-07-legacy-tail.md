# Historical STATUS tail rotated 2026-10-07

Historical notes below are preserved verbatim, not current task assignments. C97 remains active in docs/AI_HANDOFF/RUN.md. The parked-stash note is historical and is NOT authorization to pop a stash.

## 2026-10-05 — 3.4.15 (hook-chain masking fix) + OPEN: token-burn loop guards
- DONE 3.4.15: `hook-chain-runner.mjs` no longer replaces a real exit-2 gate block with "chain broke before fail-closed gate(s) ran". Root cause of handoff-planner blind retries (Write blocked by handoff-model-guard: no PLANNER_MODEL in PLAN.md → reason hidden).
- TODO (not started): circuit breaker for repeated identical blocks/spawns — same agent type respawned >N times after a block/"stopped by Claude" should halt and surface the block reason to the user instead of continuing; Handoff Stop gate ("Next:" auto-continue) should stop after K consecutive no-progress turns (no Edit/Write landed, same block). Check handoff-planner prompt: write PLAN.md with PLANNER_MODEL first.

## 2026-10-06 — 3.4.18 shipped (loop breaker + shell mask); worktree audit closed
- DONE 3.4.18: block-breaker.mjs (3rd identical PreToolUse refusal → stop/report-verbatim directive), read-only `node -e`/`python3 -c`/jq no longer a "shell write" in create-scope guard, planner/handoff-create no-retry + no-worktree contract. Parity npm/git/GitHub verified.
- CLOSED TODO A: real `git worktree add` repro against every Edit|Write and Bash PreToolUse hook (protect-files, stale-spec-guard, pre-edit-backup, skill-router, auto-allow-bash, block-dangerous, verification-guard, handoff-model-guard, context-hardcap-gate): none block worktree paths or `git worktree add/remove/prune/list`; the only worktree bug was the create-scope guard (3.4.16).
- CLOSED TODO B: Stop-gate no-progress release already exists (stop-coordinator `maxStalledBlocks` + crash-streak cap); breaker + planner prompt shipped in 3.4.18.
- DONE 3.4.19: 4vn transcript audit (last 3 days): top block reasons = shell-write false positives (50), worktree (39), EXECUTOR_MODEL skeleton (38), chain-broke (114 mentions) — all fixed 3.4.15-3.4.19; replayed real blocked commands, found+fixed `2>/dev/null;` and `for..; do jq` false positives.

## 2026-10-06 — 3.4.17 shipped (skeleton task amendment)
- DONE 3.4.17: model gate no longer blocks planner edits to existing TASK files with a skeleton Executor Report/Reviewer Verdict; blocks only when the phase section gains real content without a valid model. Test: tests/hooks/taskSkeletonAmendment.test.js. npm/git/GitHub parity verified.
- PARKED: `git stash` "agent-partial-3.4.17" holds an unverified stopped-agent draft (shellWriteHit interpreter masking so `node -e`/`python3 -c` read-only analysis isn't flagged as a shell write, block-breaker.mjs circuit breaker, planner prompt). Pop, test, then ship as 3.4.18 (TODO B).

## 2026-10-05 — 3.4.16 (worktree create-scope fix) shipped; OPEN list for fresh session
- DONE 3.4.16: handoff-model-guard classifyTarget scopes to the worktree root (inner `.claude/worktrees|.worktrees/<n>` + sibling git worktrees).
- TODO A (user asked): audit ALL PreToolUse/PostToolUse hooks (protect-files, stale-spec-guard, pre-edit-backup, auto-allow-bash, block-dangerous, sensitive-data-guard, context-hardcap-gate, handoff-model-guard tier checks reading PLAN.md/TASK via PROJECT_ROOT) for worktree path handling: CLAUDE_PROJECT_DIR=main vs file under worktree. Repro each with a real `git worktree add`; fix by resolving the worktree root, add tests.
- TODO B: circuit breaker for repeated identical block / same-agent respawn (>2) + Stop-gate no-progress release (K=3, emit `WAITING ON YOU`) + handoff-planner prompt (PLAN.md with PLANNER_MODEL first; on blocked Write report verbatim, never retry same write). Earlier subagent for this was stopped by user before finishing; nothing of it landed.
