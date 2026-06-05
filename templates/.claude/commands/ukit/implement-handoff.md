# /ukit:implement-handoff

Spawn **feature-implementer** agents in parallel waves (Sonnet / unic-code).

## Target (optional)
$ARGUMENTS
_Empty = all ready tasks. Or: "TASK-001" for a specific task._

---

1. Read `docs/AI_HANDOFF/INDEX.md`
   - Collect tasks with status `ready` (or the specific task from $ARGUMENTS)
   - If none → report and stop

2. Group tasks into waves by dependency:
   - Wave 1: tasks with `dependencies: none` or all deps already `done`
   - Wave 2+: tasks whose deps are in the previous wave

3. For each wave — spawn feature-implementer agents **in parallel**, one per task:

```
Implement docs/AI_HANDOFF/tasks/TASK-xxx.md in handoff mode.

Worktree:
  git worktree add -b handoff/task-xxx .worktrees/task-xxx
  (skip -b if branch already exists)

TDD (mandatory):
  1. Write tests from §Test Cases → run → confirm RED
  2. Implement → run → confirm GREEN
  3. Run §Verification Commands → paste full output

Executor Report (append to task file):
  EXECUTOR_TOOL / EXECUTOR_MODEL / EXECUTOR_SUBAGENT: feature-implementer
  Verification Output: <paste>
  Status: PASS | FAIL

Update INDEX.md: status → pending_review

If tests FAIL → fix in same worktree before updating status. Never mark pending_review with a FAIL.
```

4. Wait for all agents in the wave → run next wave

5. Report: PASS/FAIL per task, worktrees created, any blockers

> Switch to **Opus / unic-smart** → run `/ukit:review-handoff`
