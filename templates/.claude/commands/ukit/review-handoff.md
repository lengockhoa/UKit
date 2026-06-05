# /ukit:review-handoff

Spawn **code-reviewer** agents (Opus / unic-smart — MUST differ from executor).
After approval: merge worktree → delete branch + worktree.

## Target (optional)
$ARGUMENTS
_Empty = all pending_review tasks. Or: "TASK-001" for a specific task._

---

1. Read `docs/AI_HANDOFF/INDEX.md`
   - Collect tasks with status `pending_review` (or specific task from $ARGUMENTS)
   - If none → report and stop

2. For each task — spawn a **code-reviewer** agent:

```
Review docs/AI_HANDOFF/tasks/TASK-xxx.md

Inputs:
  - Task file (Test Plan + Verification Commands + Executor Report)
  - Diff: git -C .worktrees/task-xxx diff main

Steps:
  1. Read EXECUTOR_MODEL from Executor Report
     → REFUSE if same as your model (or model unknown)
  2. Re-run §Verification Commands fresh — do NOT trust executor output
     → If FAIL → verdict: critical_block, stop
  3. Review diff: correctness, regression risk, security, maintainability
  4. Append ## Reviewer Verdict to task file:
       VERDICT: approved | approved_minor | changes_requested | critical_block
       REVIEWER_MODEL / EXECUTOR_MODEL
       VERIFICATION_RERUN: result
       FINDINGS: critical / important / minor
       NEXT_STATUS_FOR_INDEX: <status>

  5. Update INDEX.md: set status = NEXT_STATUS_FOR_INDEX
```

3. After each agent verdict:

   **approved / approved_minor:**
   ```bash
   git merge handoff/task-xxx --no-ff -m "feat: merge TASK-xxx"
   git worktree remove .worktrees/task-xxx
   git branch -d handoff/task-xxx
   # INDEX.md: status → done
   ```

   **changes_requested / critical_block:**
   ```
   Keep worktree — executor must fix
   Write findings in task file §Discussion
   # INDEX.md: status → changes_requested | critical_block
   ```

4. Report: approved+merged tasks, tasks needing fixes, remaining worktrees

> All done? → `/ukit:clear-handoff`
> Tasks need fixes? → human runs `/ukit:implement-handoff TASK-xxx`
