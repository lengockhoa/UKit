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

Checkout integration branch for verification:
```bash
git checkout handoff/integration
```

## Step 2 — Review each task (sequential — no parallel to avoid INDEX race)

For each task:

### 2a — Model isolation check (always first)

Read `EXECUTOR_MODEL` from task file `## Executor Report`.

| Executor model | Your model | Action |
|----------------|------------|--------|
| present, ≠ yours | present | proceed |
| present, == yours | present | REFUSE → `changes_requested`: "reviewer ≠ executor required" |
| missing / blank | any | REFUSE → `changes_requested`: "EXECUTOR_MODEL missing — re-run implement" |
| "unknown" | present | proceed + NOTES: "executor model unverified — human confirm" |

### 2b — Re-run verification (on integration branch, no worktree needed)

```bash
# Already on handoff/integration from Step 1
<each command from task §Verification Commands>
```

If any command fails → verdict: `critical_block`. Stop.

### 2c — Review diff (per task, using COMMIT_SHA from Executor Report)

```bash
COMMIT_SHA=<from Executor Report>
git show $COMMIT_SHA          # what this task changed
git diff $COMMIT_SHA^..$COMMIT_SHA  # same, as diff format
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
NEXT_STATUS_FOR_INDEX: <status>
```

### 2e — Orchestrator updates INDEX.md

Set `status = NEXT_STATUS_FOR_INDEX`. Orchestrator writes INDEX, not the reviewer.

## Step 3 — After all tasks reviewed

**All `approved` or `approved_minor`:**

Update INDEX.md: all approved tasks → `done`.

**STOP. Do not commit, do not push, do not merge.** Only `docs/AI_HANDOFF/` was touched during this entire cycle. The merge + commit + push happens exclusively in `/ukit:clear-handoff`.

Report:

```
✅ All tasks approved. Cycle ready to finalize.
Run: /ukit:clear-handoff
```

**Any `changes_requested` or `critical_block`:**
Keep `handoff/integration` open. Report which tasks need fixes.

## Step 4 — Report

```
Review summary:
  TASK-001: approved
  TASK-002: changes_requested — see §Discussion
  Integration: ready for clear-handoff | pending (fix TASK-002 first)
```

**Next:**
- All approved → `/ukit:clear-handoff` (does the merge + commit + push)
- Has fixes → executor re-runs `/ukit:implement-handoff TASK-xxx`

> Claude Code: spawn `code-reviewer` (opus) per task for 2a–2d. Orchestrator handles 1, 2e, 3.
> Other tools: strong model sequentially per task, same steps.
