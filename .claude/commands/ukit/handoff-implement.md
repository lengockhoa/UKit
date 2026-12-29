# /ukit:handoff-implement — Phase 3: Execute

**Role: EXECUTOR (orchestrated)**
**Tool: any** (Claude Code / Codex / omp — your choice)
**Model: code model** (Sonnet · unic-code · cheap-smart)

> **omp model tiers:** the tiers above map to `.omp/config.yml`'s `modelRoles`, referenced from agent frontmatter as `@smol` / `@default` / `@slow`.

## Target (optional)
$ARGUMENTS
_Empty = all `ready` tasks. Or: "TASK-001" for a specific task._

> **Commits: yes, one per wave. Push: no.** Each wave is checkpointed to git so any step is
> revertible, but nothing leaves the machine — `/ukit:handoff-review` decides what gets pushed.

---

## Autonomy Contract — read before anything else

Run every `ready` task to completion in this one invocation. The human is not watching and
will not answer mid-run.

**Ask nothing after the run starts.** Every decision below has a defined automatic
resolution — take it, and note it in the wave summary:

| Situation | Required behavior |
|-----------|------------------|
| Working tree dirty at Step 1 | scoped checkpoint of run-owned paths only (`git commit --only -- <paths>`), unrelated changes untouched, continue |
| Two same-wave tasks share a file | move the later task to the next wave, continue |
| A task's agent reports FAIL | bounded local fix/investigate (max 2 distinct strategies, then replan); `blocked` only for external blocker or genuine owner-decision conflict; finish every other task, report at the end |
| Context warning fires | collapse the finished wave to one line per task, continue |
| No `ready` tasks but `changes_requested` ones exist | treat those as the work — this is a fix pass |

Escalate only for a blocker outside the repo. Never pause mid-wave to ask for `/compact`:
context is managed structurally (short agent returns + wave-boundary collapse), and the run
cursor makes an interrupted run resumable. A compaction request belongs at the end of the
command, never inside it.

### Run cursor — write after every step

Maintain `docs/AI_HANDOFF/RUN.md`, rewritten (whole file) after every numbered step:

```
Command: handoff-implement
Goal: <one sentence>
Base: <BASE>
Phase: <1|2|3|4|done>
Cursor: wave <N> batch <M> — <what just finished>
Next: <the exact next step to run>
```

If this file already exists with `Phase:` not `done` when the command starts, this is a
**continuation**: read the cursor, jump to `Next:`, skip tasks already `pending_review` or
`done`. Do not restart from Step 1 and do not ask whether to continue.

---

## Step 1 — Setup

Read `docs/AI_HANDOFF/ACTIVE.md` → get `Base: <BASE>`.
Read `docs/AI_HANDOFF/INDEX.md` → collect `ready` tasks (or the specific task named in the request above).
If there are no `ready` tasks, check for `changes_requested`/`blocked`/stale `in_progress`
ones and run those instead. A stuck record that cannot resume (orphaned worktree,
contradicting reports) gets the recovery treatment: mark it `cancelled_superseded`, create
`TASK-xxx-R1` with the same spec references/acceptance/verification, and run the
replacement — never leave stranded work just because a record was pending.
Only if nothing is actionable → report and stop, naming the gate: when INDEX has
`needs_breakdown` tasks while PLAN.md lacks `PLAN_REVIEW: Approved`, report exactly
`tasks not ready: <gate> -> run /ukit:handoff-create resume gates` — implementation does
not re-plan and does not run the gates itself; the create command owns that resume path.

Verify working tree state:
```bash
git status
```

If the working tree is dirty, do not stop — checkpoint **only the run-owned paths** (the Target
Files of the `ready` tasks plus `RUN.md`/`INDEX.md`/task files). Never `git add -A`: unrelated
modified or already-staged owner changes stay exactly as they are.
```bash
git status --porcelain
git add -- <run-owned paths>
git commit --only -m "handoff: checkpoint before implement" -- <run-owned paths>
```
`--only` commits just the listed paths and leaves other index entries staged. Do not unstage,
revert or commit unrelated changes.

## Step 2 — Build wave groups

Read each `tasks/TASK-xxx.md` for `Dependencies` field:
- Wave 1: `Dependencies: none` (or all deps already `done`)
- Wave N+1: all deps are in Wave N or earlier
- Chain A→B→C = 3 waves of 1 task each (sequential, no parallel)
- Independent A, B, C = 1 wave of 3 tasks (parallel)

### Conflict check — mandatory, before spawning any wave

For every pair of tasks landing in the same wave, compare their `Target Files` lists. If any
file path appears in both, **resolve it automatically — do not stop.** Keep the
lower-numbered task in the current wave and push the other into the next wave by adding
`Dependencies: TASK-<lower>` to its task file. Two tasks touching the same file are safe as
long as they never run concurrently, and serializing them is the one resolution that is
always correct.

This is the code-level safety net for the planner's own §2 Scope constraint (same-wave tasks
must not share a file) in case it slipped through review. Only mark a task `needs_breakdown`
when it is missing required fields — never merely for sharing a file.

### Batch each wave — mandatory

Read `handoff.maxParallelAgents` from `.ukit/storage/config.json`. A wave
with more tasks than that is split into consecutive batches of at most that many; finish
one batch completely (including 3c copy-back and worktree deletion) before starting the
next. The cap counts child workers of ONE batch/review set, summed across roles (implementers and reviewers together); the main session is outside it, and it is not a session-wide limit. It is prompt-level guidance: no hook counts children, and the host's own concurrency limit is separate.

Never spawn a whole wide wave at once. Every background agent carries its own context
window, and each finished report is injected back into this session — a wave of 20+ is
the fastest way to blow the orchestrator's own context window, which kills the run and
leaves worktrees behind. Dependencies still take priority: batching only ever narrows a
wave, never reorders it across waves.

## Step 3 — Execute wave by wave

For each wave (and for each batch within it):

### 3a — Create worktrees (from the `Base:` branch recorded in ACTIVE.md, no extra branch)
For `Worktree-Policy: existing-only`, never use the raw command below or Agent isolation.
An explicit owner exception is one RUN.md line per frozen task:
`Worktree-Allow: TASK-003 handoff/task-003 .worktrees/task-003 owner-20261025`.
Allocate only through `node .claude/ukit/index/allocate-task-worktree.mjs <absolute-project-root> TASK-003`.
It records task/branch/path/current claim and immutable HEAD before allocation under the claims lock.
An existing intent/path/branch refuses another allocation; inspect and resume the exact retained task,
never repurpose or delete it. This exception does not authorize reviewer/investigator trees or cleanup.
Other runs use the normal command:
```bash
git worktree add -b handoff/task-xxx .worktrees/task-xxx <base-branch>
```
(Omit `-b` when the branch already exists. One simple command per worktree — no variable,
no compound; `<base-branch>` is the literal branch name read from ACTIVE.md.)

### 3b — Run tasks in parallel (one agent/session per task)

**Claude Code — MANDATORY, do this before anything else in this wave:** call the Agent tool once per task **in the current batch** (in parallel, at most `handoff.maxParallelAgents`), each with `subagent_type: "feature-implementer"` (omp: the `task` tool with `agent: "feature-implementer"`, likewise invoked once per task in the batch, not once per wave). Do NOT implement the tasks yourself in the current session — this step is contracted to the code tier (sonnet/unic-code), which only the spawned agent's frontmatter model guarantees.

Each spawned agent works independently in its own worktree — **NO git commit, NO git add**:

```
Read docs/AI_HANDOFF/tasks/TASK-xxx.md
Read the SPEC.md sections named in the task's `Spec references` — the spec is the contract;
the task file is the slice. If they disagree, implement the spec and note it in the task's
## Discussion.

Playbook — if the task is a defect, read bug-fix.md from ~/.ukit/playbooks/ (perf:
performance.md, migration: migration.md) and copy its numbered steps into your todos (skip:/n/a: <reason>,
never drop one). This brief wins on conflict: no commits, TDD and the report shape below.

TDD — mandatory:
  1. Write tests from §Test Cases
     run <test command> from the worktree root (your cwd IS .worktrees/task-xxx — no cd)
     Confirm RED — paste the actual failing output, don't just assert it happened
     (immediately GREEN → test is wrong — flag this)
  2. Implement → run → confirm GREEN
  3. Run §Verification Commands inside the worktree:
     run <each verification command> from the worktree root — no cd, no compound
     Paste full output.

DO NOT run: git add, git commit, git push — leave files as-is in worktree.

Executor Report (append to task file — do NOT touch INDEX.md):
  ## Executor Report
  EXECUTOR_TOOL: <tool>
  EXECUTOR_MODEL: <exact model ID — mandatory>
  EXECUTOR_SUBAGENT: <name or "-">
  RED_OUTPUT: <paste the actual failing-test output from step 1 — a claim like
               "confirmed" without pasted output is not acceptable>
  Verification Output: <paste>
  Status: PASS | FAIL
  Note: <issues or "none">

Then RETURN TO THE ORCHESTRATOR AT MOST 10 LINES, in exactly this shape:
  TASK: TASK-xxx
  STATUS: PASS | FAIL
  EXECUTOR_MODEL: <exact model ID>
  FILES: <comma-separated changed paths>
  RED: confirmed | not-confirmed
  VERIFY: <n> commands, all pass | <first failing command + one-line reason>
  NOTE: <one line or "none">

Do NOT repeat RED_OUTPUT or verification logs in the returned message. They are already on
disk in the task file, which is where the reviewer reads them from. Pasting them back a
second time is what blows up the orchestrator's context window and kills the run mid-wave.
```

> **For the human operator, on a tool with no agent support (Codex) — not an instruction to the model:** open each task in a separate session with the code model.

### 3c — Orchestrator: land each task's work (task-scoped, receipt-backed)

Landing uses the shared helper, never an ad-hoc cp loop. `land-worktree.mjs` snapshots
the source worktree's FINAL content relative to the immutable `<base-branch>` head (the
`Base:` branch recorded in ACTIVE.md) — committed
milestone, staged, unstaged and nonignored untracked changes, with deletions, rename
origins and binary / executable / symlink semantics — and applies that exact delta to the
destination. It refuses (exit 2, no mutation, no receipt) on a dirty destination, a
target-path untracked collision, an out-of-scope change or identity drift.

For each task that reported back:

**PASS + EXECUTOR_MODEL present:**

1. Write the scope file with the **Write tool** (never a shell heredoc, no variable) to
   `docs/AI_HANDOFF/benchmark/TASK-xxx-scope.json` — every field a literal. Get each value with ONE simple
   command and paste the printed output: `git rev-parse <base-branch>` (baseCommit),
   `git -C .worktrees/task-xxx rev-parse --show-toplevel` (sourceRoot),
   `git rev-parse --show-toplevel` (destinationRoot),
   `git -C .worktrees/task-xxx rev-parse HEAD` (sourceHead), `git rev-parse HEAD`
   (destinationHead).
   ```json
   {
     "schemaVersion": 1,
     "taskId": "TASK-xxx",
     "baseCommit": "<base-branch head sha>",
     "sourceRoot": "<absolute worktree root>",
     "destinationRoot": "<absolute project root>",
     "sourceHead": "<worktree HEAD sha>",
     "destinationHead": "<project HEAD sha>",
     "targetPaths": ["<each approved path>"]
   }
   ```
   Scope file: exact task-approved target paths (both rename endpoints); written outside
   the source worktree AND outside the target set. This is coordinator metadata,
   not task implementation: keep it in the docs benchmark directory so the main-session
   ownership guard remains intact.
2. Land with ONE simple command, literal paths:
   `node .claude/ukit/index/land-worktree.mjs --scope docs/AI_HANDOFF/benchmark/TASK-xxx-scope.json --receipt docs/AI_HANDOFF/benchmark/TASK-xxx-landing.json`
   — exit 0 → landed; exit 2 → refused (untouched); exit 1 → apply/receipt failure. Landing is self-fencing: it reads the destination claims store under the claims lock held through apply+receipt, and exits 2 `worker-not-terminated` while any delegated worker claim for the task remains (handback must release it; lease expiry does not), or `claims-unreadable`/`claims-busy` (fail closed). Never fabricate a claim or receipt to pass.
   `leftOut` in the JSON names git-ignored files that did NOT land and exist only in the source worktree: carry each one over or report it; cleanup keeps the worktree while any of them is still there.
3. After each exit-0 landing, checkpoint-commit the landed paths (receipt stays outside
   the target set) BEFORE landing the next task: the helper refuses a destination with
   tracked modifications (destination-dirty), so uncommitted landed work would block every
   later task in the wave.
   ```bash
   git add -- <landed paths>
   git commit --only -m "checkpoint: TASK-xxx landed" -- <landed paths>
   ```
4. Update INDEX.md: status → pending_review (the orchestrator writes it; agents never do).

**Already-applied / divergent-history recovery (separate from normal landing):**
Use `--adopt-applied` only when the complete scoped source snapshot equals destination
blob+mode. If preserved task-record history differs, do not repeat known-failing adoption,
copy metadata, omit scope, or fabricate a landed receipt. With explicit owner authorization,
use `--reconcile-metadata <proof-json> --preflight --scope <scope-json> --receipt <new-json>`
for every affected full scope before applying the same command without `--preflight`.
File evidence must be hash-pinned and colocated with the proof in its audit directory;
hashes establish bytes, not semantic provenance: independently review that provenance.
A receipt with `receiptKind: metadata-reconciliation`, `status: reconciled`,
`completion:false`, `cleanupEligible:false` resolves only its verified integration-history
debt. Verify its HEAD/snapshot/scope identities still match; retain blocked status until
current-source independent review and the missing verification gates justify progression.
Continue those gates on the destination source, not another byte-identical adoption attempt.
This receipt is NEVER a normal landing, automatic pending_review/done transition, acceptance,
cleanup authorization or archive/completion authority; those retain their separate gates.
Preserve source worktrees and both histories, and obey any owner prohibition on cleanup.

**FAIL:**
```bash
# No landing for a FAIL report — retain the worktree and branch as recovery evidence.
# Bounded local recovery first: diagnose from the executor report, then retry with a
# different strategy (max 2 distinct strategies), or replan the task as TASK-xxx-R<n>.
# update INDEX.md: status → in_progress (fix round) — NOT blocked for a local failure.
# `blocked` only when the blocker is external (credential, dead service, network) or a
# genuine requirement conflict needs the owner; record that reason in ## Discussion.
```

**EXECUTOR_MODEL missing:**
```bash
# No model attestation → no landing authority. Retain the worktree and branch.
# update INDEX.md: status → needs_executor_report
```

**Orchestrator writes INDEX.md** — agents never touch INDEX directly.
Worktree/branch removal is a separate, receipt-gated step (`cleanup-task-worktree.mjs`) —
never an unconditional forced removal or branch deletion sitting next to the landing.

### 3d — Wave boundary: commit + context checkpoint

A wave boundary is the only safe place to shed context, because everything of value is
already on disk (task files hold the full logs, git holds the code). Do all four, in order:

1. **Checkpoint the code** — one commit per wave, so every wave is independently revertible.
   Stage and commit only this wave's landed paths (the receipt-listed targets), never `git add -A`:
   ```bash
   git add -- <wave landed paths>
   git commit --only -m "handoff: wave <N> — TASK-00x, TASK-00y" -- <wave landed paths>
   ```
   Unrelated staged or modified owner changes are left as they are.
   Do not push. `/ukit:handoff-review` owns that decision.

2. **Update the run cursor** — rewrite `docs/AI_HANDOFF/RUN.md` with `Cursor: wave <N> done`,
   `Next: wave <N+1>` (or `Step 4` if that was the last wave).

3. **Collapse the wave in working memory.** From here on, refer to the finished wave only by
   its one-line-per-task summary. Do not re-read task files, restate executor reports, or
   quote earlier diffs. The reviewer reads what it needs from disk itself.

4. **Continue.** If a UKit context warning has fired, say one line —
   `context checkpoint: wave <N> collapsed` — and start the next wave anyway. Do not ask for
   `/compact` here. If the session ends regardless, `RUN.md` plus the `SessionStart` resume
   hook bring the run back to exactly this point.

Then create the next wave's worktrees from the recorded `Base:` branch and repeat 3a–3c.

## Step 4 — Finalize: verify cleanup

All waves complete. Verify:

```bash
git worktree list          # every remaining .worktrees/* entry must be named in the retained-reason report
git branch | grep handoff  # every handoff/* branch must be named in the retained-reason report
git log --oneline -n 10    # one commit per wave
git status                 # clean, or only trailing edits from the last wave
```

Every remaining `.worktrees/*` entry and every `handoff/*` branch must be named in a
**retained-reason report**: receipt missing, not approved, FAIL, missing model, dirty vs
snapshot, unmerged history. Unexplained leftovers fail the gate; nothing is removed by force.
An eligible task is retired only through the shared, receipt-gated helper
(`node .claude/ukit/index/cleanup-task-worktree.mjs --receipt <json> --approval <json> --apply`).

All changes are committed as **one commit per wave on the recorded `Base:` branch**, nothing pushed. Worktrees and
branches are retired only through the receipt-gated helper; any that remain are named in the
retained-reason report. Set `Phase: done` in `docs/AI_HANDOFF/RUN.md` only when no task is
still open.

## Step 5 — Report

```
Wave summary:
  Wave 1: TASK-001 [pending_review], TASK-002 [blocked]
  Wave 2: TASK-003 [pending_review]
Commits: <K> wave commits on <BASE>, not pushed
Retained (receipt-gated cleanup): <worktree/branch — reason> | none
Blocked (needs you): <TASK-xxx — one-line reason> | none
```

**Next:** switch to strong model → `/ukit:handoff-review`

If this session is now heavy, keep going: the wave commits, `INDEX.md` and `RUN.md` hold all
the state the review phase needs, and the host auto-compacts. At most one trailing report line
may say `/compact` is advisable if context is still high after compaction — never stop for it.
