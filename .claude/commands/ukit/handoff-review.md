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

Never pause mid-review to ask for `/compact`. Reviewer agents return bounded verdict blocks
for the orchestrator to persist with `Edit`; a compaction request belongs at the end, never inside.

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

Classify by what the diff can show. An empty diff is NOT automatically "implement incomplete":
- If `pending_review` tasks exist and the diff is empty, check the task kind first. A product task (changes source/tests) with an empty diff means implementation did not land — report those tasks as still `ready`, do not review them. An evidence-only or status-only task with an empty diff is a legitimate read-only review: review the executor report and verification output on disk, never create fake edits or fake tests to make the diff non-empty, and never lower acceptance criteria.
- If there are no `pending_review` tasks at all, report which tasks are still `ready` and stop; there is nothing to review yet.

## Step 2 — Review the diff

**Batch the review set — mandatory.** Read `handoff.maxParallelAgents` from `.ukit/storage/config.json`. If more `pending_review` tasks exist than that, split into consecutive batches of at most that many; finish one batch's verdicts (2a–2d, appended to each task file) before starting the next. The cap counts child workers of ONE batch/review set, summed across roles (implementers and reviewers together); the main session is outside it, and it is not a session-wide limit. It is prompt-level guidance: no hook counts children, and the host's own concurrency limit is separate.

**Spawn the review panel — MANDATORY, do this before anything else:** read `modelRoles['review-panel']` from `.ukit/storage/config.json` → `modelRoles` (default `['smart','code','lite']`; omp tier aliases `@smol`/`@default`/`@slow`). For each `pending_review` task in the batch, call the Agent tool **once per panel entry** (in parallel, bounded by `handoff.maxParallelAgents`), each with `subagent_type: "code-reviewer"` (omp: the `task` tool with `agent: "code-reviewer"`, likewise invoked once per panel entry per task) — each member bound to its panel tier and setting `PANEL_MEMBER: <tier>` in its verdict. Reviewers return the complete verdict block (≤30 lines), without shell writes; the orchestrator appends it with `Edit` to the task file, preserving prior rounds, before aggregation or status updates. No reviewer writes INDEX or task files; serial persistence avoids shared-write races. Do NOT review the diff yourself in the current session — this step is contracted to the panel tiers and MUST differ from the executor's model, which only the spawned agent's frontmatter model guarantees. Pass each agent: the task file path, the executor's report, and the diff.

Degenerate panel: if `modelRoles['review-panel']` is empty or has one entry, spawn a single reviewer and require `PANEL_MEMBER: solo` in its verdict.

**omp `tasks[]` dispatch — ordinary entries only.** When batching reviewers through the omp `task` tool, every `tasks[]` entry carries only the fields ordinary dispatch supports — `agent`, `name`, `task` — and nothing else:

```yaml
tasks:
  - agent: "code-reviewer"
    name: "TASK-001-smart"
    task: "Review docs/AI_HANDOFF/tasks/TASK-001.md per /ukit:handoff-review Step 2a-2d. PANEL_MEMBER: smart. Return the complete bounded verdict block; no file writes."
  - agent: "code-reviewer"
    name: "TASK-001-code"
    task: "Review docs/AI_HANDOFF/tasks/TASK-001.md per /ukit:handoff-review Step 2a-2d. PANEL_MEMBER: code. Return the complete bounded verdict block; no file writes."
```

Never add fields ordinary dispatch does not support: `sourceSession` and a per-task `model` are not supported there — omp 18.12.5 batch validation rejects them deterministically (confirmed in the installed binary's validator; not advertised as a live-probe pass) — and model binding comes from agent frontmatter via `modelRoles`, never from a task field. There is no seance workaround for reviewer dispatch. A deterministic validation rejection is never retried with identical args. A retry is allowed only after a relevant argument changes — `agent`, or the `tasks[]` entry's unsupported-field set (removing `sourceSession`/`model`). Prompt reword, `read`, and `status` text are NOT relevant changes: they never make a retry legitimate and never reset the failure budget, which stays the existing `maxAttemptsPerFailure: 2`. When that budget is spent, preserve across resume — in the task's `## Discussion` or the `RUN.md` cursor — a compact normalized error (prose stripped) plus the relevant key fingerprint and the attempt count, mark that task's verification `NOT_RUN` (never `PASS` — unverified work is not verified), and continue with independent tasks. Host pre-hook rejection behavior is unknown: never assume a hook will or will not catch the same call.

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

If any command fails → `VERDICT: CRITICAL` with `NEXT_STATUS_FOR_INDEX: critical_block` for this task. That ends **this task's**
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
VERDICT: APPROVED | APPROVED-WITH-MINOR | CHANGES-REQUESTED | CRITICAL
REVIEWER_MODEL: <your exact model ID>
EXECUTOR_MODEL: <from Executor Report>
REVIEW_KIND: product | integration-evidence | status-only
PANEL_MEMBER: <panel tier | solo | ->
VERIFICATION_RERUN: PASS | FAIL | NOT_RUN | N/A
  command: <exact command, or ->
  result: <actual pass/fail counts or NOT_RUN/N/A with reason>
TEST_PLAN_COVERAGE: all-followed | partial — <gaps> | missing — <gaps>
NOTES: <acceptance limitations, or none>
FINDINGS:
  critical: <file:line — what fails> | none
  important: <file:line — risk> | none
  minor: <style/naming> | none
NEXT_STATUS_FOR_INDEX: approved | approved_minor | changes_requested | critical_block
```

`VERDICT:` uses the aggregator's canonical hyphen vocabulary — underscore spellings (`changes_requested`, `critical_block`, `approved_with_minor`) parse to the same verdicts, so a blocking reviewer is never dropped as unparsed. `NOT_RUN` = the required re-run never executed in your session; `FAIL` = it executed and failed; either blocks approval. `N/A` is legitimate only when this review has no executable required checks (`command: -` or none) — an `N/A` beside a declared executable `command:` counts as `NOT_RUN`. `REVIEW_KIND` comes from the Step 1 classification; it scopes only the implementation-TDD evidence (new tests + RED_OUTPUT) — required executable checks and the task's original acceptance criteria are never waived, and approving an evidence review never marks product acceptance met.

Return this routing header followed by the complete verdict block above; the orchestrator persists the block with `Edit` before reading it back and advancing 2e:
```
TASK: TASK-xxx
VERDICT: approved | approved_minor | changes_requested | critical_block
REVIEWER_MODEL: <exact model ID>
VERIFICATION_RERUN: PASS | FAIL | NOT_RUN | N/A (+ one-line reason)
BLOCKING: <one line per critical/important finding, or "none">
```
The return `VERDICT:` carries the NEXT_STATUS_FOR_INDEX vocabulary; the on-disk block's `VERDICT:` field uses the canonical hyphen vocabulary above.
Return actionable findings inside the bounded block, not the diff or raw verification logs.

### 2e — Aggregate the panel + lead bucketing

Once the orchestrator has serially appended and read back every panel member's returned `## Reviewer Verdict`, run:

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
`NEXT_STATUS_FOR_INDEX`. The aggregate reads every `VERIFICATION_RERUN` header and
`result:` line in a block and fails closed: `FAIL`/`NOT_RUN` in any position —
including repeated or contradicting headers — block approval, and an `N/A` beside a
declared executable command counts as `NOT_RUN` (a placeholder `command: -` or no
command line keeps a genuine no-check review legitimate). Underscore verdict aliases
parse to the canonical hyphen verdicts, so a member following the template always
votes; a genuinely unparsable block never votes (named in `UNPARSED`), and zero
parseable blocks fail closed to `changes_requested`.

Then the **lead member** (first entry in `modelRoles['review-panel']` = the judgment
tier) applies the lead-judgment buckets to every finding — **Act on** / **Consider** /
**Noted** / **Dismissed** — and returns a `## Panel Consensus` block carrying the
Agreement Map and bucketed findings; the orchestrator appends it with `Edit` to the task file. `Act on` findings feed Step 3's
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
3. Copy changes back, then checkpoint only the fix-round paths (never `git add -A`). Worktree
   removal is a separate receipt-gated step (`cleanup-task-worktree.mjs`), not a forced delete:
   ```bash
   git add -- <fix-round landed paths>
   git commit --only -m "handoff: fix round <N> — TASK-00x" -- <fix-round landed paths>
   ```
4. Re-review **only the tasks touched this round**, in parallel, per 2a–2f — panel spawn, aggregation, and lead bucketing included. The reviewers must
   still differ from the executor model and still re-runs verification itself.
5. Update `INDEX.md` and `RUN.md`. Exit when everything is approved.

After round 2, a task still failing gets one bounded investigate/replan pass (a new strategy or a
`TASK-xxx-R<n>` replacement, never a silent loop). Only an external blocker or a genuine
requirement conflict that needs the owner justifies `blocked`; record the reason in its
`## Discussion` thread and name it in the report. A local test or review failure alone is not
`blocked`. **Every other task still proceeds to Step
4** — one stubborn task must not hold the rest hostage.

## Step 4 — Commit + push

Update `INDEX.md`: approved tasks with acceptance met → `done`; still-failing tasks stay at their last non-approved
status (`changes_requested`/`critical_block`) with the bounded investigate/replan reason in `## Discussion`.
`blocked` is set only for an external blocker or a genuine requirement conflict that needs the owner.

Commit only the review-owned paths that are still uncommitted (never `git add -A`), then push once:
```bash
git add -- <review-owned paths>
git commit --only -m "handoff: review <goal>" -- <review-owned paths>   # skip if nothing left to commit
git push origin $BASE
```

Push without asking — `git push` is in the settings `allow` list precisely so an unattended
run never stalls at the last step. Force-push stays denied, so this can only fast-forward.

If some tasks are `blocked`, still push: the approved work is reviewed, tested and
committed, and the per-wave commits make any subset revertible.

Set `Phase: done` in `docs/AI_HANDOFF/RUN.md` only after all assigned work and required
integration/delivery verification are complete. Otherwise retain the actual phase, scope and
next repair step; a partial review or push does not complete the run.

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

> Cycle finished. State is persisted (git, INDEX.md, RUN.md); the host auto-compacts and the
> next cycle resumes from disk. (Optional: `/compact` is advisable only if context is still high.)

Never stop to ask for a compaction — at most this one trailing line. All state lives in git,
`INDEX.md` and `RUN.md`, so a compacted or fresh session resumes with nothing lost.

> Orchestrator (this session) handles Step 1, 2e, 2f, and 3 directly — those are not delegated.
> **For the human operator, on a tool with no agent support (Codex) — not an instruction to the model:** manually switch to the strong model, run 2a–2d per task (one session at a time, panel members sequentially), then run `review-panel-aggregate.mjs` and apply the lead buckets yourself.
