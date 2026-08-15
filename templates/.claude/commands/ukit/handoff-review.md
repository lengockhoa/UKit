# /ukit:handoff-review — Phase 4: Review

**Role: REVIEWER**
**Tool: any** (Claude Code / Codex / Antigravity / Kilo / OpenCode — your choice)
**Model: strong model, MUST differ from executor** (Opus · unic-smart · strongest available)

## Target (optional)
$ARGUMENTS
_Empty = all `pending_review` tasks. Or: "TASK-001" for a specific task._

> **NO git commit. NO git push.** Reviewer only reads and reports. Human decides when to commit.

---

## Step 1 — Setup

Read `docs/AI_HANDOFF/ACTIVE.md` → get `Base: <BASE>`.
Read `docs/AI_HANDOFF/INDEX.md` → collect `pending_review` tasks (or specific task).
If none → report and stop.

Verify there are uncommitted changes from handoff-implement:
```bash
git status           # should show modified/new files, no handoff branches/worktrees
git diff --stat      # summary of all changes
```

If `git diff` is empty and `git status` is clean → handoff-implement was not completed. Stop and re-run it.

## Step 2 — Review the diff

**Batch the review set — mandatory.** Read `handoff.maxParallelAgents` from `.ukit/storage/config.json` (default **10**). If more `pending_review` tasks exist than that, split into consecutive batches of at most that many; finish one batch's verdicts (2a–2d, appended to each task file) before starting the next.

**Claude Code — MANDATORY, do this before anything else:** for each batch, call the Agent tool once per `pending_review` task **in parallel** (at most `handoff.maxParallelAgents`), each with `subagent_type: "code-reviewer"`. Reviewer agents only read the diff and append a verdict to their own task file — no worktree, no shared write target — so running them in parallel carries none of Phase 3's file-conflict risk. Do NOT review the diff yourself in the current session — this step is contracted to the strong tier (opus/unic-smart) and MUST differ from the executor's model, which only the spawned agent's frontmatter model guarantees. Pass each agent: the task file path, the executor's report, and the diff.

The spawned reviewer agent performs 2a–2d below per task:

### 2a — Model isolation check (always first)

Read `EXECUTOR_MODEL` from each task file `## Executor Report`.

| Executor model | Your model | Action |
|----------------|------------|--------|
| present, ≠ yours | present | proceed |
| present, == yours | present | REFUSE → `changes_requested`: "reviewer ≠ executor required" |
| missing / blank | any | REFUSE → `changes_requested`: "EXECUTOR_MODEL missing — re-run handoff-implement" |
| "unknown" | present | proceed + NOTES: "executor model unverified — human confirm" |

### 2b — Re-run verification

```bash
<each command from §Verification Commands across all tasks>
```

If any command fails → verdict: `critical_block`. Stop.

### 2c — Review unified diff

```bash
git diff             # all uncommitted changes vs $BASE
git status           # overview of modified/new/deleted files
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

**DO NOT commit. DO NOT push.** Leave the working tree as-is for human review.

Report:
```
✅ All tasks approved.
Uncommitted changes are in the working tree — human commits when ready.
  git diff --stat     ← review summary
  git add . && git commit -m "..."   ← when ready
```

**Any `changes_requested` or `critical_block`:**

Report which files need fixes. Executor re-runs `/ukit:handoff-implement TASK-xxx`.
Changes from the failed task remain in the working tree — executor fixes them in place (no new worktree needed for simple fixes).

## Step 4 — Report

```
Review summary:
  TASK-001: approved
  TASK-002: changes_requested — see §Discussion
  Working tree: unchanged — human commits when satisfied
```

**Next:**
- All approved → human reviews `git diff` and commits manually.
- Has fixes → executor re-runs `/ukit:handoff-implement TASK-xxx`

> Orchestrator (this session) handles Step 1, 2e, and 3 directly — those are not delegated.
> Other tools without subagent support: manually switch to the strong model, run 2a–2d per task (one session at a time).
