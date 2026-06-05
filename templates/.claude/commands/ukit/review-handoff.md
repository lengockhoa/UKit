# /ukit:review-handoff — Phase 4: Review

**Role: REVIEWER**
**Tool: any** (Claude Code / Codex / Antigravity / Kilo / OpenCode — your choice)
**Model: strong model, MUST differ from executor** (Opus · unic-smart · strongest available)

## Target (optional)
$ARGUMENTS
_Empty = all `pending_review` tasks. Or: "TASK-001" for a specific task._

---

## Step 1 — Setup

Read `docs/AI_HANDOFF/ACTIVE.md` → get `Base: <BASE>`.
Read `docs/AI_HANDOFF/INDEX.md` → collect `pending_review` tasks (or specific task).
If none → report and stop.

## Step 2 — Review each task

**IMPORTANT: run tasks sequentially (not parallel) to avoid INDEX.md race conditions.**

For each task:

### 2a — Model isolation check (do this first, always)

Read `EXECUTOR_MODEL` from `## Executor Report` in task file.

| Executor model | Your model | Action |
|----------------|------------|--------|
| present, ≠ yours | present | proceed |
| present, == yours | present | REFUSE → `changes_requested`: "reviewer model must differ from executor" |
| missing / blank | any | REFUSE → `changes_requested`: "EXECUTOR_MODEL not reported — executor must re-run and fill in" |
| "unknown" | present | proceed, add NOTES: "executor model unverified — human confirm before merge" |

### 2b — Re-run verification (in the worktree, not main)

```bash
# Run INSIDE the task's worktree — not from root:
cd .worktrees/task-xxx
<each command from §Verification Commands>
```

If any command fails → verdict: `critical_block`. Stop — do not review code.

### 2c — Review diff

```bash
# What this task added on top of its wave base:
BASE_OF_TASK=$(git merge-base handoff/integration handoff/task-xxx)
git diff $BASE_OF_TASK..handoff/task-xxx
```

Check: correctness, regression risk, security, edge cases, maintainability.

### 2d — Append verdict to task file

```
## Reviewer Verdict
VERDICT: approved | approved_minor | changes_requested | critical_block
REVIEWER_MODEL: <your exact model ID>
EXECUTOR_MODEL: <from Executor Report>
VERIFICATION_RERUN: PASS | FAIL
FINDINGS:
  critical: <file:line — what fails> | none
  important: <file:line — risk> | none
  minor: <style/naming> | none
NEXT_STATUS_FOR_INDEX: approved | approved_minor | changes_requested | critical_block
```

### 2e — Orchestrator updates INDEX.md

Set `status = NEXT_STATUS_FOR_INDEX` for this task.
(Reviewer writes verdict to task file; orchestrator writes INDEX — same principle as implement.)

## Step 3 — After all tasks reviewed: handle integration

**Only if all tasks are `approved` or `approved_minor`:**

```bash
# Merge integration → BASE (single merge, one clean history entry)
git checkout $BASE
if git merge handoff/integration --no-ff -m "feat: handoff cycle complete"; then
  # Cleanup all task worktrees + branches
  for task in $(git worktree list | grep '.worktrees/task-' | awk '{print $1}'); do
    name=$(basename $task)
    git worktree remove $task --force
    git branch -d handoff/$name 2>/dev/null || git branch -D handoff/$name
  done
  git branch -d handoff/integration
  # INDEX.md: all approved tasks → done
else
  git merge --abort
  # Report: unexpected conflict on integration→BASE merge. Human must resolve manually.
fi
```

**If any task has `changes_requested` or `critical_block`:**
Keep all worktrees and integration branch open.
Report which tasks need fixes.

## Step 4 — Report

```
Review summary:
  TASK-001: approved — merged
  TASK-002: changes_requested — see §Discussion
  Integration: pending (TASK-002 needs fix first)
  Worktrees remaining: .worktrees/task-002
```

**Next:**
- All approved + merged → `/ukit:clear-handoff`
- Has fixes → executor re-runs `/ukit:implement-handoff TASK-xxx`

> Claude Code: spawn `code-reviewer` agent (opus) per task for Steps 2a–2e. Orchestrator handles Steps 1, 2e (INDEX write), and Step 3.
> Other tools: use strong model sequentially per task, same steps.
