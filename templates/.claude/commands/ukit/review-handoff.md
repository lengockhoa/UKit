# /ukit:review-handoff — Phase 4: Review

**Role: REVIEWER**
**Tool: any** (Claude Code / Codex / Antigravity / Kilo / OpenCode — your choice)
**Model: strong model, MUST differ from executor** (Opus · unic-smart · strongest available)

## Target (optional)
$ARGUMENTS
_Empty = all `pending_review` tasks. Or: "TASK-001" for a specific task._

---

1. Read `docs/AI_HANDOFF/INDEX.md`
   - Collect tasks with status `pending_review` (or specific task from $ARGUMENTS)
   - If none → report and stop

2. For each task — **MUST use a different model than the executor**:

   ```
   Read task file: docs/AI_HANDOFF/tasks/TASK-xxx.md

   Model isolation check (first thing):
     Read EXECUTOR_MODEL from Executor Report
     → REFUSE if your model == EXECUTOR_MODEL (or either is unknown)
     → This is non-negotiable. Same model reviewing its own work defeats the quality gate.

   Re-run §Verification Commands fresh:
     → Do NOT trust executor's output. Run them yourself.
     → If FAIL → verdict: critical_block. Stop.

   Review diff:
     git -C .worktrees/task-xxx diff main
     Check: correctness, regression risk, security, edge cases, maintainability

   Append ## Reviewer Verdict to task file:
     VERDICT: approved | approved_minor | changes_requested | critical_block
     REVIEWER_MODEL: <your model>
     EXECUTOR_MODEL: <from report>
     VERIFICATION_RERUN: PASS | FAIL
     FINDINGS:
       critical: ...
       important: ...
       minor: ...
     NEXT_STATUS_FOR_INDEX: <status>

   Update INDEX.md: status = NEXT_STATUS_FOR_INDEX
   ```

   > Claude Code: spawn `code-reviewer` agent (opus) per task.
   > Other tools: switch to strong model (different from executor), follow steps above per task.

3. After each verdict:

   **approved / approved_minor →** merge + cleanup:
   ```bash
   git merge handoff/task-xxx --no-ff -m "feat: merge TASK-xxx"
   git worktree remove .worktrees/task-xxx
   git branch -d handoff/task-xxx
   # INDEX.md: status → done
   ```

   **changes_requested / critical_block →** keep worktree for executor to fix:
   ```
   Write findings in §Discussion of task file
   # INDEX.md: status → changes_requested | critical_block
   ```

4. Report: merged tasks, tasks needing fixes, remaining worktrees

**Next:**
- All done → `/ukit:clear-handoff`
- Has fixes → executor runs `/ukit:implement-handoff TASK-xxx`
