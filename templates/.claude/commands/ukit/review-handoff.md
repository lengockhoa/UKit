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

Verify we are on `$BASE` with staged changes from implement-handoff:
```bash
git status          # should show staged changes, no handoff branches/worktrees
git diff --staged --stat   # summary of everything implement-handoff merged
```

If `git diff --staged` is empty → implement-handoff was not completed. Stop and re-run it.

## Step 2 — Review the staged diff

### 2a — Model isolation check (always first)

Read `EXECUTOR_MODEL` from each task file `## Executor Report`.

| Executor model | Your model | Action |
|----------------|------------|--------|
| present, ≠ yours | present | proceed |
| present, == yours | present | REFUSE → `changes_requested`: "reviewer ≠ executor required" |
| missing / blank | any | REFUSE → `changes_requested`: "EXECUTOR_MODEL missing — re-run implement" |
| "unknown" | present | proceed + NOTES: "executor model unverified — human confirm" |

### 2b — Re-run verification (on staged working tree)

```bash
<each command from §Verification Commands across all tasks>
```

If any command fails → verdict: `critical_block`. Stop.

### 2c — Review unified diff

```bash
git diff --staged        # full staged diff vs $BASE
```

Review as one unified diff — correctness, regression risk, security, edge cases, maintainability.
Cross-reference with each task's intent in `docs/AI_HANDOFF/tasks/TASK-xxx.md`.

### 2d — Append verdict to each task file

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
NEXT_STATUS_FOR_INDEX: <status>
```

### 2e — Orchestrator updates INDEX.md

Set `status = NEXT_STATUS_FOR_INDEX`. Orchestrator writes INDEX, not the reviewer.

## Step 3 — After all tasks reviewed

**All `approved` or `approved_minor`:**

Update INDEX.md: all approved tasks → `done`.

Commit the staged changes:
```bash
git add docs/AI_HANDOFF/
git commit -m "feat: complete handoff cycle"
git push origin $BASE
```

Report:
```
✅ All tasks approved and committed to $BASE.
Handoff cycle complete.
```

**Any `changes_requested` or `critical_block`:**

Do NOT commit. Unstage all changes and re-open the cycle:
```bash
git restore --staged .
```
Report which tasks need fixes. Executor re-runs `/ukit:implement-handoff TASK-xxx`.

## Step 4 — Report

```
Review summary:
  TASK-001: approved
  TASK-002: changes_requested — see §Discussion
  Result: committed to $BASE | changes requested (staged reset, re-implement needed)
```

**Next:**
- All approved → done. Committed to `$BASE`.
- Has fixes → unstage (`git restore --staged .`) + executor re-runs `/ukit:implement-handoff TASK-xxx`

> Claude Code: spawn `code-reviewer` (opus) per task for 2a–2d. Orchestrator handles 1, 2e, 3.
> Other tools: strong model sequentially per task, same steps.
