# /ukit:implement-handoff — Phase 3: Execute

**Role: EXECUTOR**
**Tool: any** (Claude Code / Codex / Antigravity / Kilo / OpenCode — your choice)
**Model: code model** (Sonnet · unic-code · cheap-smart available)

## Target (optional)
$ARGUMENTS
_Empty = all `ready` tasks. Or: "TASK-001" for a specific task._

---

1. Read `docs/AI_HANDOFF/INDEX.md`
   - Collect all tasks with status `ready` (or specific task from $ARGUMENTS)
   - If none → report and stop

2. Group into waves by dependency:
   - Wave 1: `dependencies: none` or all deps already `done`
   - Wave 2+: depends on previous wave

3. For each wave — run tasks **in parallel** (one agent/session per task):

   **Each task executor does:**

   ```
   Worktree (isolated per task):
     git worktree add -b handoff/task-xxx .worktrees/task-xxx
     (omit -b if branch already exists)

   TDD — mandatory:
     1. Read §Test Cases from task file
     2. Write tests → run → confirm RED
     3. Implement → run → confirm GREEN
     4. Run §Verification Commands → paste full output

   Executor Report (append to task file):
     ## Executor Report
     EXECUTOR_TOOL: <tool name>
     EXECUTOR_MODEL: <exact model ID — must be honest, reviewer will check>
     Verification Output: <paste>
     Status: PASS | FAIL

   Update INDEX.md: status → pending_review

   If FAIL → fix in same worktree before updating status.
   Never mark pending_review while tests still fail.
   ```

   > Claude Code: spawn `feature-implementer` agent per task (parallel).
   > Other tools: open each task in a separate session/tab with code model, follow steps above.

4. Wait for all tasks in wave → run next wave if any

5. Report: PASS/FAIL per task, worktrees created, blockers

**Next:** switch to strong model → `/ukit:review-handoff`
