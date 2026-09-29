# /ukit:handoff-review — Phase 4: Review

**Role: REVIEWER**
**Tool: any** (Claude Code / Codex / omp — your choice)
**Model: strong model, MUST differ from executor** (Opus · unic-smart · strongest available)

> **omp model tiers:** the tiers above map to `.omp/config.yml`'s `modelRoles`, referenced from agent frontmatter as `@smol` / `@default` / `@slow`.

## Target (optional)
$ARGUMENTS
_Empty = all `pending_review` tasks. Or: "TASK-001" for a specific task._

> **The reviewer agents never commit.** The orchestrator does: it checkpoints each fix round
> and, once the set is approved, pushes. Force-push stays denied.

---

## Autonomy Contract — read before anything else

Review every `pending_review` task and drive the set to a decision in this one invocation.
The human is not watching.

**Ask nothing after the run starts.** Findings do not end the run — they start the auto-fix
loop (Step 3). Escalate only for a blocker outside the repo, or a task still failing after
both fix rounds, and even then finish everything else first.

Never pause mid-review to ask for `/compact`. Reviewer agents return ≤6 lines and write the
full verdict to disk; a compaction request belongs at the end of the command, never inside it.

Maintain `docs/AI_HANDOFF/RUN.md` (`Command: handoff-review`, `Phase:`, `Cursor:`, `Next:`)
after every step. If it already exists with `Phase:` not `done`, this is a **continuation**:
jump to `Next:` instead of restarting, and do not ask whether to continue.

---

## Step 1 — Setup

Read `docs/AI_HANDOFF/ACTIVE.md` → get `Base: <BASE>`.
Read `docs/AI_HANDOFF/INDEX.md` → collect `pending_review` tasks (or specific task).
If none → report and stop.

`/ukit:handoff-implement` commits one commit per wave, so the changes under review are in
commits since the plan commit, not only in the working tree. Resolve the review range once:
```bash
PLAN_COMMIT=$(git log --format=%H --grep='^handoff: plan' -n 1)
git diff --stat $PLAN_COMMIT   # every handoff change: wave commits + working tree
git status                     # no handoff branches/worktrees should remain
```

If that diff is empty → handoff-implement was not completed. Report which tasks are still
`ready` and stop; there is nothing to review yet.

## Step 2 — Review the diff

**Batch the review set — mandatory.** Read `handoff.maxParallelAgents` from `.ukit/storage/config.json`. If more `pending_review` tasks exist than that, split into consecutive batches of at most that many; finish one batch's verdicts (2a–2d, appended to each task file) before starting the next.

**Spawn the review panel — MANDATORY, do this before anything else:** read `modelRoles['review-panel']` from `.ukit/storage/config.json` → `modelRoles` (default `['smart','code','lite']`; omp tier aliases `@smol`/`@default`/`@slow`). For each `pending_review` task in the batch, call the Agent tool **once per panel entry** (in parallel, bounded by `handoff.maxParallelAgents`), each with `subagent_type: "code-reviewer"` (omp: the `task` tool with `agent: "code-reviewer"`, likewise invoked once per panel entry per task) — each member bound to its panel tier and setting `PANEL_MEMBER: <tier>` in its verdict. Reviewer agents only read the diff and append a verdict to their own task file — no worktree, no shared write target — so running them in parallel carries none of Phase 3's file-conflict risk. Do NOT review the diff yourself in the current session — this step is contracted to the panel tiers and MUST differ from the executor's model, which only the spawned agent's frontmatter model guarantees. Pass each agent: the task file path, the executor's report, and the diff.

Degenerate panel: if `modelRoles['review-panel']` is empty or has one entry, spawn a single reviewer and require `PANEL_MEMBER: solo` in its verdict.

Each spawned reviewer agent performs 2a–2d below per task:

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

If any command fails → verdict: `critical_block` for this task. That ends **this task's**
review, not the run — the orchestrator picks it up in Step 3's auto-fix loop.

### 2c — Review unified diff

```bash
git diff $PLAN_COMMIT   # every handoff change: wave commits + working tree
git status              # overview of modified/new/deleted files
```

Review as one unified diff — correctness, regression risk, security, edge cases, maintainability.
Cross-reference each task's intent in `docs/AI_HANDOFF/tasks/TASK-xxx.md` AND the
`Spec references` sections it names in `docs/AI_HANDOFF/SPEC.md` — spec compliance is the
primary correctness bar; a diff that drifts from the spec's contract fails even when it
matches the task file's wording.

### 2d — Append verdict to each task file

```
## Reviewer Verdict
VERDICT: approved | approved_minor | changes_requested | critical_block
REVIEWER_MODEL: <your exact model ID>
EXECUTOR_MODEL: <from Executor Report>
PANEL_MEMBER: <panel tier | solo | ->
VERIFICATION_RERUN: PASS | FAIL
FINDINGS:
  critical: <file:line — what fails> | none
  important: <file:line — risk> | none
  minor: <style/naming> | none
NEXT_STATUS_FOR_INDEX: <status>
```

Then return to the orchestrator **at most 6 lines** — the full verdict is already on disk:
```
TASK: TASK-xxx
VERDICT: approved | approved_minor | changes_requested | critical_block
REVIEWER_MODEL: <exact model ID>
VERIFICATION_RERUN: PASS | FAIL
BLOCKING: <one line per critical/important finding, or "none">
```
Do not paste the diff, the findings prose, or verification logs back into the orchestrator.

### 2e — Aggregate the panel + lead bucketing

Once every panel member for a task has appended its `## Reviewer Verdict`, run:

```bash
node .claude/ukit/index/review-panel-aggregate.mjs docs/AI_HANDOFF/tasks/TASK-xxx.md
```

The script emits an Agreement Map (finding → set of panel members reporting it) and a
consensus verdict (`approved` when ≥2 members approve and no critical;
`changes_requested` on ≥1 critical verdict/finding, ≥1 member requesting
changes, or zero parseable verdict blocks — it fails closed; else
`approved_minor`). Only the latest review round counts: `## Reviewer Verdict
(round N)` blocks supersede earlier rounds.
`consensus≥2 identical findings = high signal` — a finding reported by two or more
members is high-signal. The consensus verdict, not any single member's vote, drives
`NEXT_STATUS_FOR_INDEX`.

Then the **lead member** (first entry in `modelRoles['review-panel']` = the judgment
tier) applies the lead-judgment buckets to every finding — **Act on** / **Consider** /
**Noted** / **Dismissed** — and appends a `## Panel Consensus` block to the task file
carrying the Agreement Map and the bucketed findings. `Act on` findings feed Step 3's
auto-fix loop; `Consider`/`Noted`/`Dismissed` are advisory. A high-signal finding must
not be bucketed below `Consider` without a stated reason.

Stage gate (unic-decision): findings stay generated by the general-LLM panel — only
the FINAL verdict/bucket pass consults the local decision model. When
`decisionPlane.families.review.stage` (`.ukit/storage/config.json`) is not `off`, the
lead member's finding bucketing and the panel verdict go through
`node .claude/ukit/index/review-verdict.mjs --panel` (registered keys
`review.panel-verdict.v1` + `review.finding-bucket.v1`) instead of free judgment;
pipe the extracted findings (id/severity/file:line/short claim — never diff hunks)
as JSON on stdin. At stage `off` or on any `outcomeClass` ≠ `accepted`/`partial`
(gateway unavailable, invalid answers) the deterministic severity aggregate above
stays authoritative. Model isolation is preserved: the verdict pass is the local
decision model, so reviewer ≠ executor still stands.

### 2f — Orchestrator updates INDEX.md

Set `status = NEXT_STATUS_FOR_INDEX`. Orchestrator writes INDEX, not the reviewer.

## Step 3 — Auto-fix loop (max 2 rounds)

Any task with `changes_requested` or `critical_block` enters this loop. **Do not report to
the human and stop** — an unattended review that ends in a to-do list is what stretches a
cycle across days.

For round in 1..2:

1. Collect every task not yet `approved`/`approved_minor`. If none, exit the loop.
2. Group them into waves by `Dependencies`, auto-serializing any pair that shares a target
   file. Spawn one `feature-implementer` per task **in parallel**, at most
   `handoff.maxParallelAgents`, each in its own worktree. Each agent gets:
   - the task file path — it reads its own `## Reviewer Verdict` from disk, so do not paste
     findings into the prompt;
   - the instruction: fix every `critical` and `important` finding, leave `minor` alone
     unless trivially safe, keep existing tests green, add a regression test per critical
     finding, re-run §Verification Commands, and append `## Executor Report (fix round <N>)`
     to the task file;
   - a ≤10-line return contract (`TASK` / `STATUS` / `EXECUTOR_MODEL` / `FILES` / `VERIFY` /
     `NOTE`) — no pasted logs.
3. Copy changes back, delete worktrees, then checkpoint:
   ```bash
   git add -A && git commit -m "handoff: fix round <N> — TASK-00x"
   ```
4. Re-review **only the tasks touched this round**, in parallel, per 2a–2f — panel spawn, aggregation, and lead bucketing included. The reviewers must
   still differ from the executor model and still re-runs verification itself.
5. Update `INDEX.md` and `RUN.md`. Exit when everything is approved.

After round 2, a task still failing is genuinely stuck: leave it `blocked`, record why in its
`## Discussion` thread, and name it in the report. **Every other task still proceeds to Step
4** — one stubborn task must not hold the rest hostage.

## Step 4 — Commit + push

Update `INDEX.md`: approved tasks → `done`; still-failing tasks → `blocked`.

Commit anything left uncommitted, then push once:
```bash
git add -A && git commit -m "handoff: review <goal>"   # skip if nothing left to commit
git push origin $BASE
```

Push without asking — `git push` is in the settings `allow` list precisely so an unattended
run never stalls at the last step. Force-push stays denied, so this can only fast-forward.

If some tasks are `blocked`, still push: the approved work is reviewed, tested and
committed, and the per-wave commits make any subset revertible.

Set `Phase: done` in `docs/AI_HANDOFF/RUN.md`.

## Step 5 — Report

```
Review summary:
  TASK-001: approved
  TASK-002: approved (fix round 1)
  TASK-003: blocked — <one-line reason>
Fix rounds used: <0|1|2>
Git: <K> commits pushed to <BASE>
Blocked (needs you): <TASK-xxx> | none
```

Then, as the last line:

> Cycle finished. Run `/compact` before starting the next cycle — this session carries the
> whole review history and the next cycle deserves a clean window.

This is the only place this command may ask for a compaction. All state lives in git,
`INDEX.md` and `RUN.md`, so a compacted or fresh session resumes with nothing lost.

> Orchestrator (this session) handles Step 1, 2e, 2f, and 3 directly — those are not delegated.
> **For the human operator, on a tool with no agent support (Codex) — not an instruction to the model:** manually switch to the strong model, run 2a–2d per task (one session at a time, panel members sequentially), then run `review-panel-aggregate.mjs` and apply the lead buckets yourself.
