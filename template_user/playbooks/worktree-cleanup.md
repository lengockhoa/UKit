---
id: worktree-cleanup
lanes: [local-fix, local-build]
---
You own this workspace-hygiene pass. Reclaim stale/merged worktrees — every
removal sits behind a per-entry safety check, never a blanket sweep. If the
user says "new task", re-route — do not treat the message as the next step.
1. Confirm this is cleanup territory: accumulated `.worktrees/*` entries (or
   linked worktrees anywhere) left by completed or abandoned runs. A repo
   with no extra worktrees is already clean — report that and stop.
2. Enumerate candidates and classify them. Run
   `node .claude/ukit/index/worktree-sweep.mjs` (dry-run is the default — it
   reads `git worktree list --porcelain`, classifies each entry
   merged/stale/active, and prints the classification table with a per-entry
   verdict). It removes nothing.
3. Read the verdicts. Each non-main worktree is `safe` or a named skip —
   `skip-dirty` (uncommitted work), `skip-locked` (git lock, deliberate),
   `skip-active` (a resumable-run record or a `docs/AI_HANDOFF/RUN.md` cursor
   whose phase is not `done`/`blocked`), `skip-detached-head`. The gate is
   per entry: no uncommitted work AND no active run.
4. Apply — removal is a destructive operation: a worktree's checkout is
   deleted, so `Ask the human` before running `--apply`, even when every
   candidate reads `safe`. With authorization, run
   `node .claude/ukit/index/worktree-sweep.mjs --apply`; it runs
   `git worktree remove` only on `safe` entries and prints each removal's
   gate verdict. Skipped entries are named in the report and left untouched.
5. Report and finish: all stale/merged worktrees reclaimed, nothing active or
   dirty touched. Nothing safe to remove, or everything skipped, is a report
   — print the verdicts, never exit silently.
Machinery: `worktree-sweep.mjs` over `git` porcelain — full on Claude Code
and omp via Bash; on Codex run the same commands manually — enforcement stays
advisory/instruction-mediated, never a live gate claim.
Reply: the classification list with every per-entry verdict, what was removed
(and under which authorization), and what was skipped.
Ask the human only for: irreversible writes (every `--apply` removal), a
genuine preference call no experiment settles, or a real dead end. Everything
else: do it, report it.
