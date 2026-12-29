# /ukit:handoff-fullstack — Full Pipeline: Plan → Implement → Review

**Role: ORCHESTRATOR**
**Tool: any** (Claude Code / Codex / omp — your choice)

## Model Split

| Work type | Model |
|-----------|-------|
| Light work (git ops, reads, summaries, consolidation) | haiku · unic-lite · lightest available |
| Implementation (TDD, write code, edit files) | sonnet · unic-code · code model |
| Planning + Review (reasoning, design, verification) | opus · unic-smart · strongest available |

> Claude Code: spawn `ukit-small-task-maintainer` (haiku) for light steps; spawn `handoff-planner` (opus) for planning; spawn `feature-implementer` (sonnet) agents for implementation; spawn `code-reviewer` (opus) per task for review.
>
> omp: same four agents, launched with the `task` tool (`agent: "<name>"`). They live in `.omp/agents/` and bind their tier through `model: "@smol"` / `"@default"` / `"@slow"`, resolved via `modelRoles` in `.omp/config.yml` — you do not pass a model name.

> **omp model tiers:** the tiers above map to `.omp/config.yml`'s `modelRoles`, referenced from agent frontmatter as `@smol` / `@default` / `@slow`.

---

## Problem / feature
$ARGUMENTS

> **If the **Problem / feature** section above is empty:** Do NOT proceed. Ask the user: "What problem or feature would you like to tackle in this handoff cycle? Please describe it in one or more sentences." Wait for the answer before running any phase.

---

## Autonomy Contract — read before anything else

This command is a **one-shot pipeline**. The human is not watching. Treat every phase below
as unattended: they may walk away after submitting the request and come back to a finished
result.

**The single question window is P0, before any file is written.** If the **Problem / feature** section above leaves a
choice that would change what gets built — not how it gets built — batch every such question
into **one** `AskUserQuestion` call (max 4 questions, each with a `(Recommended)` first
option) and resolve them all at once. Record the answers in `PLAN.md` §1.

**After P0 closes, do not ask the human anything until the Final Report.** Every decision
point in the phases below has a defined automatic resolution. Take it. Specifically:

| Situation | Old behavior | Required behavior now |
|-----------|--------------|----------------------|
| Scope spans multiple subsystems | wait for confirmation | decompose into sequential cycles, run cycle 1 now, queue the rest in `INDEX.md` |
| Plan review returns `Issues Found` | up to 3 rounds, then stop | bounded repair + fresh independent escalation per P2.5; unresolved tasks stay `needs_breakdown` with `PLAN_REVIEW: Unresolved`, only independently cleared work proceeds |
| Two same-wave tasks share a file | STOP | move the later task to the next wave (add the dependency), continue |
| INDEX has `pending_review`/`blocked` tasks | STOP | **resume** — see Resume below |
| Reviewer returns `changes_requested`/`critical_block` | report and stop | run the Phase 4 auto-fix loop (max 2 rounds) |
| Verification command fails | stop | fix and re-verify inside the auto-fix loop |

Escalate to the human **only** for a valid blocker:
- an external blocker outside the repo (missing credential, external service down, network/API unreachable), or
- a genuine requirement conflict that only the owner can decide (two owner requirements that cannot both be met).

Even then, finish every independent task first and report what was left undone.

**BLOCKED is reserved for valid blockers. Local failures: route to repair or replan, NEVER BLOCKED.**
**Internal failures are never blockers.** Failing tests, review findings, and repairs that exhausted
their cap are internal failures. They get bounded escalation, never an infinite retry, an endless
replan loop, or a DONE claim:
1. Retry the same edit at most `orchestration.maxAttemptsPerFailure` (2) times.
2. Then change strategy: investigate the cause and apply a different fix (`maxRecoveryStrategies`, 2).
3. Then record progress: note the failure, its attempts and strategies in the task's `## Discussion`
   thread, mark the task not approved, and continue every independent task.

A stuck task is never approved by cap and is NOT an external block.
Continue independent tasks while a blocked branch waits.

**Never pause to ask for `/compact`.** Context is managed structurally — subagents write full
logs to disk and return short summaries (see 3b), and the run cursor makes the pipeline
resumable. If compaction does happen, the run resumes from the cursor automatically.

### Run cursor — write after every step

Maintain `docs/AI_HANDOFF/RUN.md`. Rewrite it (whole file — the fixed field block below,
exactly as many lines as the fields in play) immediately after every numbered step completes.
Before dispatching any mutating worker (including blueprint folding), write and read back the
P0/P1 cursor with the actual phase, frozen scope, next action and known job references. Do not
defer cursor creation until P2; omit ExitPredicate until P2 pins it, never invent a satisfied one.
Reconcile partial writes and existing jobs from that cursor on interruption; never restart the fold blindly.
The invocation's RunId must come from an authoritative UKit invocation binding, not from transcript text or a guessed value. If no binding is available, do not create or rewrite a cursor or claim ownership; report the missing invocation provenance as BLOCKED. On resume, verify that the existing cursor's RunId matches that binding before changing it.

```
Command: handoff-fullstack
RunId: <exact invocation RunId supplied by the UKit hook; never invent or backfill>
Goal: <one sentence from the **Problem / feature** section above>
Base: <BASE branch>
Phase: <P0|P1|P2|P2.5|P3|I1|I2|I3|I4|R1|R2|R3|R4|R4.5|R5|F|done|blocked>
Cursor: wave <N> batch <M> — <what just finished>
Next: <the exact next step to run>
ExitPredicate: all(<term>[,<term>...])   # written once at P2; never relaxed
Cycle: <NN>   # current assigned cycle; preserve through reset/archive and resume
QuietScans: <n>/<required>   # only while sweeping for stragglers near the end
Acceptance: <the acceptance line the CurrentTask must satisfy>   # optional
CurrentTask: <TASK-xxx>   # optional; the single task mid-flight right now
RetryFingerprint: <stable id of the failing step>   # optional; retry-loop identity
RetryCount: <n>   # optional; consecutive attempts of that fingerprint
ScopePlans: <slug[,slug...]> | none   # optional; history/archive/Ready-for-AI items the invocation authorized
ScopeQueue: <slug[,slug...]> | none   # optional; the queued blueprints frozen into this run at P2
TaskScope: cycle-<NN>/TASK-001 = queue:<slug>   # repeat per imported task; cycle-qualified key (TASK ids are reused across cycles); plan:<ScopePlans entry> for an authorized plan
TaskScope: cycle-<NN>/TASK-001-R1 = repair:TASK-001   # unqualified parent = same cycle; repair:cycle-<NN>/TASK-xxx pins an explicit older-cycle parent
Authorization: <one line — who authorized the scope and from which invocation>   # optional
LateCreate: <slug> — <disposition>   # optional; a create that arrived mid-run, never auto-folded
```

**Scope fields are additive and optional, and they survive compaction.** After a compact, the SessionStart resume hook carries `ScopePlans` / `ScopeQueue` / `Authorization` unchanged, so the run never re-derives its scope. A RUN.md without them behaves exactly as before:
`ScopeQueue` absent means every queued blueprint counts toward the run-all backlog (legacy).
When `ScopeQueue` is present, only the listed slugs count; a blueprint queued after the run froze
its scope never extends that run. These fields carry the run's authorized scope across compact and
session boundaries; they never replace INDEX.md or RUN.md authority.

**Late creates do not expand scope.** A blueprint or Ready-for-AI item that appears mid-run and is
not in `ScopeQueue`/`ScopePlans` is recorded as `LateCreate:` with disposition `Backlog`. A late create does not expand scope and is never silently folded in. Repairs of work already assigned to this run
still continue. When folding a blueprint or authorized plan into INDEX, stamp a repeated
`TaskScope:` line for every assigned task in RUN.md. A repair/replan stamps `repair:<original task>`
(unqualified parent resolves in the same cycle) or `repair:cycle-<NN>/<original task>` (explicit
older-cycle parent) and inherits that task's scope, including across repair chains — never
unrelated late scope.

**Task ids are reused across cycles — qualify scope keys.** Stamp every new `TaskScope:` mapping
cycle-qualified (`cycle-<NN>/TASK-001`, same spelling the run's `Cycle:` field and claim cycles
normalize to). A task id reused in a later cycle never overwrites or inherits an earlier cycle's
scope or repair chain: the current cycle's mapping governs the live INDEX evaluation and each
archive cycle's mapping governs its ARCHIVE snapshot. Preserve ALL mapping lines on disk across
compaction, resume and cycle transition — retain the original mapping even after its task closes;
never rewrite or drop an older cycle's lines when opening the next cycle. Legacy unqualified
mappings stay honored only while no other cycle qualified the same id; an unqualified mapping that
collides with a cycle-qualified one is ambiguous and keeps the run in reconciliation instead of
guessing the old cycle. Completion, blocked and archive predicates use the same membership
selector: exclude only a task mapped to a different cycle/queue than the one being evaluated, and
refuse completion while any in-scope mapping is unresolved — unknown, conflicting, malformed,
cyclic or ambiguous mappings remain included and require reconciliation against the source before
declaring completion; never guess away unmapped obligations. The resume hook prints a bounded
slice of the frozen map (the current cycle plus the CurrentTask repair chain, hard-capped); the
full map is never truncated on disk — read `docs/AI_HANDOFF/RUN.md` for the remainder. Legacy runs
without frozen scope retain all INDEX rows. The eight-column INDEX format is unchanged.

**Compact-carry fields.** `Acceptance`, `CurrentTask`, `RetryFingerprint` and `RetryCount`
are what a compacted session carries forward — these four lines plus `Goal`/`Next:`, never
the full subagent prompts. The SessionStart resume hook prints them verbatim after a
compact. On resume, work from the cursor: read `RUN.md` + `INDEX.md` and make a bounded
read of only the section for the active phase in this file — never a full re-read of the
whole command. Retry rule: a `RetryFingerprint` whose `RetryCount` has reached
`orchestration.maxAttemptsPerFailure` (2) must continue with a changed strategy, never the
same edit again.

`ExitPredicate` grammar: `all(<term>[,<term>...])` or a single term; terms are
`index:all-done`, `git:clean`, `file-exists:<relpath>`; goal-level runs add
`agents:none-running` and `verify:pass` (an unprovable term reads as unmet, never
as an error). The executor evaluates it mechanically before the cursor claims
`Phase: done` — a `done` claim with failing terms is bounced back with the
per-term state. A `done` claim with NO `ExitPredicate` line evaluates the default
`all(index:all-done)` over the current backlog (a project with no `INDEX.md` at
all keeps the plain phase-only release). Keep the line verbatim on every rewrite.

**Goal status vs cycle.** The run reports two layers: the CYCLE (the `Phase:`/
`Cursor:` lines above) and the GOAL — `Status: RUNNING|PAUSED|BLOCKED|COMPLETED`,
derived mechanically from the cursor, the current `INDEX.md` backlog (including
review-created repair tasks and tasks added mid-run), running agents, and
verification evidence. `COMPLETED` is only ever derived — cursor `Phase: done`,
every in-scope task `done`/`cancelled_superseded`, `agents:none-running`,
`verify:pass`, dependency-consistent (no task `done` behind an unfinished
dependency), final snapshot consistent — never claimed from model text. An
optional `Paused: yes` line marks a quota/user pause: the gate releases instead
of forcing continuation, and nothing resumes until an explicit instruction.

**Run-all rule.** When the invocation is a run-all instruction, the run cursor records `GoalScope: run-all`; a finalized (header-only `INDEX.md`) cycle then does NOT release the stop while consumable `queued/` blueprints remain or the queue is unreadable — open the next cycle. A run-all instruction ("run all remaining tasks", "finish
everything", "chạy hết các task còn lại") binds the GOAL, not one cycle: a
`Phase: done` cursor over an unfinished backlog is bounced straight back with the
default `all(index:all-done)` until the backlog is empty. A single-task prompt
("run task 3") never triggers the goal loop. The loop stays bounded: the stall
breaker (unchanged cursor AND task snapshot) and the per-task
`maxAttemptsPerFailure` cap release a run that keeps failing the same wall.

This file is the resume contract. It costs one small write per step and is what turns an
interrupted run into a continuable one.

### State-file write verification — "verify the write"

Every Write/Edit to a handoff state file — `INDEX.md`, `ACTIVE.md`, `RUN.md`,
`SPEC.md`, `PLAN.md`, `tasks/TASK-*.md` — can be silently lost to a transient
filesystem error (the Write tool's own `open()` has been observed to fail with
EAGAIN while the write is reported as done). After each such write:

1. **Read it back** and confirm the marker you just wrote is present — the
   `Status:` row, `Phase:`/`Cursor:` line, or section heading the write was
   supposed to change.
2. **On mismatch or read failure, retry the write once.**
3. **On second failure, STOP the pipeline** and report the file plus the error —
   never continue on unverified state. A stale `INDEX.md`/`RUN.md` is how a run
   ships silent corruption.

Wherever a step below says **verify the write**, it means this rule.

### Resume — when the run is re-invoked mid-flight

An existing cursor is not itself ownership. To resume a bound run from a new task or
session, the user must explicitly invoke `/ukit:handoff-fullstack --resume-run=<RunId>`
with its exact RunId; the invocation hook must verify the binding and current route.
Missing, mismatched or unverified identity means BLOCKED without changing the cursor.
A bare invocation continues when the current task already owns the cursor. It cannot
transfer ownership from an earlier task, even if there is only one cursor: the cursor
is not authorization. This is a compatibility change for older bare cross-task resumes;
use the exact RunId from the original authoritative invocation with `--resume-run`.
If that identity or binding is unavailable, stop without rewriting the cursor.

If `docs/AI_HANDOFF/RUN.md` exists with `Phase:` not `done` or `blocked` and the
current route owns its RunId, this is a **continuation, not a new cycle**. Do NOT re-plan, do NOT overwrite `PLAN.md`, do NOT ask
the human whether to continue. Read the cursor, then jump straight to `Next:` and carry on.
Tasks already `done` are skipped. `pending_review` tasks are NOT re-implemented — they go to
the R-phase review (R2–R4). `ready`, `in_progress`, `changes_requested` and `blocked` tasks
are routed to implementation/fix (I-phase). Any nonterminal state gets a branch; none is
skipped silently.

`Phase: blocked` releases the current run at Stop when no independent work remains,
but an authorized explicit invocation may continue its frozen scope; it is not a new
cycle. `Phase: done` is terminal. A nonterminal run may also be paused (`Paused: yes`),
with backlog and scope retained and no completion minted.

### Legacy run without a RunId — explicit adoption

A live cursor written before ownership existed has no `RunId:` line, so no session owns it and
a bare invocation is refused. The refusal prints the exact command; the owner runs
`/ukit:handoff-fullstack --adopt-legacy-run=<RunId>` where `<RunId>` is the digest of that exact
cursor. Adoption is never automatic (not at session start, not at Stop, not from the Skill tool).
It refuses a stale snapshot, a completed run, a cursor that already has a RunId, and any run that
already has an owner or invalid identity state. It creates the identity through the same ownership
authority, then adds only a `RunId:` line; phase, scope, queue and ExitPredicate are untouched, and it
never marks the run done or repairs a malformed ExitPredicate. After an interrupted adoption only the same
session may re-invoke the same command to finish it.

### Explicit invocation reacquires ownership

An explicit resume may lift a liveness pause only after the current route's ownership is verified. The rewrite must keep `Phase:`, scope, and the queue untouched and be read back. Ordinary prompts, startup, and clear never lift it.

`/ukit:handoff-create` is planning-only and makes a session's handoff intent *planning* — so
while the human is planning, the SessionStart compact/resume hook never
forces a paused run back into implementation. This command is the explicit counter-action:

- An authorized invocation makes the session's handoff intent *implementation* again.
  Ownership is retained by the current owner or transferred only by a verified explicit
  resume claim; invoking the skill alone does not reacquire a foreign cursor.
- Work queued by planning is **not lost**: it waits in `INDEX.md`/`PLAN.md` until this
  explicit invocation (or `/ukit:handoff-implement`) claims it.

Enforcement is therefore never weakened — it is scoped to *which* command the session
actually invoked. A session driving this pipeline still cannot stop early; a session that
only planned never gets bounced into a run it did not ask for.

---

## §0 — Completion contract (terminal outputs)

This run has exactly **two** legal ways to end:

- `HANDOFF FULLSTACK COMPLETE` — the completion gate in Phase F passed. First line of the
  final report, verbatim.
- `HANDOFF FULLSTACK BLOCKED` — every remaining task depends on the same valid blocker (an external
  blocker such as a missing credential, dead service, or permission wall, or a genuine requirement
  conflict that needs the owner's decision) AND no safe local work exists. Internal failures
  never qualify. Write
  `Phase: blocked` to RUN.md before emitting it so the cursor records the blocker.

Nothing else ends the run. A recap is a progress notification, not a stopping point. If you
emit a checkpoint it MUST use this shape and be followed by immediate work:

```
CHECKPOINT — WORK CONTINUING
Cycle:
Completed since last checkpoint:
Currently executing:
Exact next action:
Verification status:
Run cursor updated: YES
```

Never stop at `recap: ... Next: ...` while unfinished work remains — continue the `Next:` step
in this turn. UKit v4 registers no blocking Stop hook: ending a turn is always allowed and never
certifies completion; the open cursor is what lets the run resume.

### Pre-stop reconciliation — decide the stop yourself

Nothing outside this executor holds the run open. Before ANY turn ends — mid-wave or at
the end of the pipeline — reconcile the run once, explicitly, against this checklist and
then choose the ending yourself:

1. **Tasks** — every in-scope task is `done`/`cancelled_superseded`, or its real phase and
   next step are in the cursor. Nothing is left "almost done" without a record.
2. **Acceptance** — every done task's acceptance criteria carry verification evidence on
   disk (command + output). Never waived, never assumed.
3. **Findings** — every review/plan finding is dispositioned: fixed, or recorded as
   `changes_requested`/`needs_breakdown` with its open signature. Nothing silently open.
4. **Jobs** — every spawned agent/background job is awaited through the host's own
   mechanics (agent task result, background-shell output) and its report is consumed into
   run state before the next step. NEVER spawn a second job for work a live job is
   already doing — await the live one and consume its result.
5. **Independent work** — a blocked or waiting branch never strands independent tasks:
   they ran first (Autonomy Contract).
6. **Integration** — landed work is committed (scoped `--only` commits); worktrees and
   branches are cleaned, or every survivor is named in the retained-reason report.
7. **Release** — the run's single push (R5) happened, or the reason it did not is named.
8. **Consumer** — when a task or the goal names consumer/release evidence, it is recorded;
   a missing consumer gate is work remaining, not a stop.
9. **Pause** — a pause (`Paused: yes`, set via `/ukit:handoff-clear` or an explicit user
   instruction) releases the session: the backlog is retained, completion is never
   minted, and nothing resumes until an explicit instruction lifts the pause.
10. **Blocker** — `HANDOFF FULLSTACK BLOCKED` only when every remaining task shares one
    valid external blocker, evidence and attempted fixes are recorded, and no safe local
    work exists.

**Turn wait ≠ run done.** If reconciliation leaves a live job running, a host async
result pending, or any checklist item open, the correct outcome is a **turn wait**: bound
the wait with the host's own mechanics, write the CHECKPOINT block above (cursor updated:
YES), and keep the run alive. A turn wait is never `Phase: done` and never claims
completion. If the wait ends in a compaction, the cursor plus the SessionStart resume
hook continue the run — never a manual `/compact` instruction loop. If Ready independent
work exists, select and run it first; a turn wait is only for an actual pending host event
with no runnable independent scope. **Pause** (`Paused: yes`) and **cancel** are releases,
not completion: they emit no terminal line and mint nothing. **Blocked** is a terminal
release, not done: `HANDOFF FULLSTACK BLOCKED` is emitted only when no safe local work
remains. **Run done** is only §0's `HANDOFF FULLSTACK COMPLETE` after F4, with the checklist
green item by item. The Final Report states scope-complete and correct termination as two
separate facts.

**Completed runs are not restarted by their own echo.** If this session is re-invoked (a
stale watchdog job, a repeated prompt, a queued wakeup) and `RUN.md` still reads
`Phase: done` with its ExitPredicate satisfied, the invocation is a **no-op**: re-verify
the predicate cheaply, re-emit the completion report if one is due, disarm the stale
watchdog job, and stop. A new cycle starts ONLY from a new explicit user request — never
from the run's own completion echo.

---

## Phase 0 — Sweep & Inventory (before planning)

Before Phase 1, build the authoritative task inventory — the run owns **all** unfinished
work, not only the current plan:

1. `docs/AI_HANDOFF/INDEX.md` — every task not `done`/`cancelled_superseded`.
2. `docs/AI_HANDOFF/tasks/TASK-*.md` — stale `in_progress` from a dead session, `blocked`,
   `changes_requested`, `needs_executor_report`, `needs_breakdown`.
3. Previous cycles — `docs/AI_HANDOFF/HISTORY.md` and `archive/` for cycles closed with
   unfinished tasks. Their leftovers join THIS cycle ONLY when named by the invocation or listed
   in the run's `ScopePlans:` field (see the RUN cursor). Unnamed history/archive leftovers are
   reported as `Backlog:` and are never auto-imported.
4. `docs/TASKS.md` — `Ready for AI` items are newly-assigned work. Fold one into the plan only when the
   invocation names it or it is listed in `ScopePlans:`; otherwise report it as `Backlog:`.
5. `docs/AI_HANDOFF/queued/*/` — dormant blueprints. A planning run that could **not**
   touch the canonical plan (a live run was in flight) queues its SPEC/PLAN/tasks under
   `docs/AI_HANDOFF/queued/<slug>/` instead of overwriting (see `/ukit:handoff-create`).
   When this run is planning a fresh cycle (P2), sweep those blueprints in: copy a
   blueprint's tasks into `tasks/TASK-xxx.md` and schedule them like any other item. Never
   overwrite a blueprint — a blueprint the run decides to defer stays queued.
   Blueprints WITHOUT the `QueueIntent` metadata are still folded in as described above.
   A blueprint whose header carries `QueueIntent: deliberate-future` is the exception: it is
   **not folded** in; report it as `Backlog: <slug>` and leave it untouched. Only blueprints
   whose LEDGER rows are `deferred` carry that header. Mandatory overflow (`feasible`/`adapted`
   rows queued by create because the plan exceeded 10 tasks) is queued WITHOUT `QueueIntent`,
   so it is folded in here like any legacy blueprint and is never silently excluded.
   A blueprint marked `QueueIntent: superseded|stale` with a verified `QueueSupersededBy:` provenance
   (`archive:cycle-NN` covering every task, or `queue:<slug>`) is excluded as `Superseded: <slug>`;
   unprovable metadata fails closed and the blueprint still counts — reconcile it (or set
   `Phase: blocked` for an owner decision), never archive or delete it to silence the gate. Inspect
   read-only with `node .claude/ukit/runtime/resumable-run.mjs queue-status <projectRoot>`.
   Backlog items do not count toward `index:all-done` / `ExitPredicate`, so they never block completion. Only
   an explicit slug in the invocation drains one (one blueprint per invocation). The
   create phase of this command applies the same advisor intake as `/ukit:handoff-create`
   — including the SOURCE snapshot (`node .claude/ukit/index/source-snapshot.mjs
   <original-path> docs/AI_HANDOFF/SOURCE.md`, or `source snapshot MISSING` stated in
   PLAN/LEDGER when it cannot run) and the plan-count rule: an owner-stated plan count is
   delivered as that many real plans (the first under the planning root, each further one
   its own `docs/AI_HANDOFF/queued/<slug>/` blueprint with its own SPEC.md/PLAN.md/tasks/;
   labels inside one PLAN never satisfy a stated count; verify mechanically with
   `node .claude/ukit/index/plan-count.mjs docs/AI_HANDOFF <N>` → `PLAN_COUNT: ok (<found>/<N>)`;
   if impossible, record an explicit owner-decision item).
6. `git status` / `git diff` — uncommitted work-in-progress that must be finished or
   checkpointed, never silently dropped.

The inventory feeds P2: the planner either schedules every discovered item or records why
it is out of scope (§1/§2 of PLAN.md). Silent omission is a plan defect — a queued
blueprint dropped without either scheduling or a recorded reason is exactly that defect.

**Resume gates before planning.** If INDEX.md has `needs_breakdown` rows and PLAN.md has no
`PLAN_REVIEW: Approved`, a previous planning run died before both gates completed: do NOT
re-intake the request, do NOT re-run the advisor chain, do NOT rewrite SPEC/PLAN/tasks, and
never overwrite the existing plan on this path. Run only the missing gates on the existing
plan — the per-task validator (`--record`, P2 step 5) for tasks lacking a recorded
`Validator:` line, and the P2.5 independent review — then flip per the ready gate and
continue from P3. If a gate cannot run, leave the statuses as they are and name the missing
gate in INDEX.md and ACTIVE.md.

> **Never overwrite a live run to consume a queued blueprint.** Fold only through P2's
> normal plan-write path. On Resume, continue an already-authorized fold recorded in the
> cursor's frozen scope and `Next:`; reconcile partial writes and existing jobs first.
> Do not admit unrelated queued blueprints: leave those untouched for the next cycle.

**Recovery rule — stuck task records.** For every `pending`, stale `in_progress`, or
`blocked` task whose record cannot be cleanly resumed (invalid state, orphaned worktree
gone, contradicting reports):

1. Inspect code/tests/git to see what is actually missing.
2. Recoverable → finish the original task in place.
3. Not recoverable → mark the old row `cancelled_superseded`, create `TASK-xxx-R1`
   (`-R2`, …) with the same spec references, acceptance criteria and verification, link
   both files' `## Discussion` threads, and execute the replacement in this cycle.
4. Never leave stranded work merely because a task record was pending.

---

## Watchdog — surviving idle and new assignments

The run must keep itself alive without the human watching.

- **Stop gate (v3.9 semantics, finite):** the completion gate may re-prompt a premature stop (capped, released on owner STOP / real blocker). The executor itself carries the
  run forward: after each completed step it updates `RUN.md` and runs the next eligible step.
  When RUN.md carries `ExitPredicate:`, only write `Phase: done` once the predicate evaluates true.
  An idle host keeps the cursor open; the SessionStart compact/resume hook or an explicit
  `/ukit:handoff-fullstack` resumes it.
- **Scheduled wakeup (when the harness offers one):** use the supported host event wait, not
  a polling job. Do not create a duplicate job: arm at most one resume wakeup while a real
  host event is pending, and cancel it on pause, cancel, blocker, or completion
  (`Phase: done` / `blocked` / `Paused: yes`). Claude Code's supported mechanics are the
  background-task notification and SessionStart resume hook; `CronCreate` is used only when the harness offers no
  event wait.
- **Harnesses with neither:** treat EVERY activation as a watchdog recovery turn — read
  RUN.md first, rescan the inventory, continue `Next:`.

**Quiet-period rule.** The run may finish only after the frozen assigned scope is empty AND
`handoff.fullstack.quietScansRequired` (default 2) consecutive watchdog scans find, within that
frozen scope only, no new assignment, no recoverable task, and no uncommitted intended change.
Work outside the frozen scope (a queued blueprint not in `ScopeQueue`, an unnamed history item) is
never counted by a quiet scan. Record each quiet
scan in RUN.md as `QuietScans: <n>/<required>`. A scan that finds anything resets the
counter. A new in-scope recoverable task (assigned or repair of assigned work) starts work in this
run. A late create outside `ScopeQueue`/`ScopePlans` is recorded as `LateCreate:` (Backlog) and does
not start a new cycle.

---

## Phase 1+2 — Plan (strong model)

### P1 — Read context (lite model)

**Claude Code — MANDATORY, do this before anything else in P1:** call the Agent tool with `subagent_type: "ukit-small-task-maintainer"` (omp: the `task` tool with `agent: "ukit-small-task-maintainer"`). Do NOT read these files yourself in the current session — this step is contracted to the lite tier (haiku/unic-lite), which only the spawned agent's frontmatter model guarantees. Ask it to return a compact summary of:

1. `docs/AI_HANDOFF/INDEX.md` — current tasks + statuses (or "empty / no tasks")
2. `docs/AI_HANDOFF/ACTIVE.md` — active cycle info (or "no active cycle")
3. `docs/AI_HANDOFF/RULES.md` — PLAN.md 6-section format, Task Gate required fields, state machine
4. `docs/AI_HANDOFF/tasks/_TEMPLATE.md` — task file structure

Return a compact summary. Do NOT write any files yet.

> **For the human operator, on a tool with no agent support (Codex) — not an instruction to the model:** manually switch to the lite model and run P1 yourself.

### P2 — Write PLAN.md + task files (strong model)

**Claude Code — MANDATORY, do this before anything else in P2:** call the Agent tool with `subagent_type: "handoff-planner"` (omp: the `task` tool with `agent: "handoff-planner"`), passing it the P1 summary and the **Problem / feature** section above. Do NOT write PLAN.md or task files yourself in the current session — this step is contracted to the strong tier (opus/unic-smart), which only the spawned agent's frontmatter model guarantees.

The planner agent does the following (use P1 summary — do NOT re-read files):

1. **Guard — check INDEX statuses:**
   - **Resume gates — `needs_breakdown` rows and PLAN.md without `PLAN_REVIEW: Approved`:**
     a previous planning run died before both gates. Never re-intake and never rewrite
     SPEC/PLAN/tasks, never overwrite the existing plan. Run only the missing gates on the
     existing plan — the per-task validator (`--record`, step 5 below) for tasks lacking a
     recorded `Validator:` line and the P2.5 independent review — flip per the ready gate,
     and report; the orchestrator continues from P3.
   - All tasks are `ready` (planning only) → **only an explicit amendment may overwrite**: when the human explicitly names this plan to amend, first copy every prior file (PLAN.md, SPEC.md, LEDGER.md, NOTES.md, SOURCE.md, tasks/TASK-*.md, when present) to the next unused `amendments/rev-<NN>/` (scan existing rev dirs, take max+1, never reuse one). Then run the mechanical guard ONCE — `node .claude/ukit/index/amend-guard.mjs docs/AI_HANDOFF PLAN.md SPEC.md`, naming every file about to be rewritten — and proceed only on `AMEND_GUARD: ok` (the checker is mechanical; its invocation is prose). Then compose the revised PLAN.md in full: carry the existing `## Amendment History` forward and append this amendment's entry (prior review rounds and verdicts; prior requirement, decision and task versions with what changed and why; each change's `invalidated` evidence: tasks, executor reports, verdicts that no longer hold). Write the revised PLAN.md only after that entry is in the composed text, so the overwrite can never drop the history. An **independent new request** is NOT an amendment: write its plan under `docs/AI_HANDOFF/queued/<slug>/` (the queued lane, see Phase 0) and never overwrite the existing canonical plan.
   - Any task has status `pending_review`, `changes_requested`, `merge_conflict`, or `blocked` → **do not overwrite, and do not stop either.** Mid-flight work exists. Skip the rest of P2 entirely, write the run cursor with `Phase: I1`, and hand control back to the orchestrator to resume from Phase 3 with the surviving tasks (see Resume in the Autonomy Contract). Overwriting is what is unsafe here — stopping is not required.
   - No tasks → fresh cycle, proceed.

2. **Resolve base branch:** run ONE simple command — `git symbolic-ref --short HEAD` — and
   use the printed branch name as a literal (`<base-branch>`) in ACTIVE.md's `Base:` line
   and in every later command (worktree creation, final push). No assignment, no command
   substitution, no compound.

3. **Write `docs/AI_HANDOFF/SPEC.md`** — the detailed implementation spec, from
   `template_project/docs/AI_HANDOFF/SPEC.md`'s section list (or RULES.md §Spec). It must be
   concrete enough that an executor implements without guessing: exact paths, module and
   API names, schemas, validation rules, permissions, empty/error states, migration
   behavior, and test expectations — every applicable section filled, open questions
   resolved to chosen defaults recorded inline. Implementation begins from SPEC+PLAN,
   never from the raw request.

4. **Write `docs/AI_HANDOFF/PLAN.md`** — all 6 sections mandatory:
   - §1 Intent — problem + success definition
   - §2 Scope — in / out of scope; same-wave tasks must not modify the same file (prevents merge conflicts)
   - §3 Approach — solution, trade-offs, alternatives rejected
   - §4 Test Plan — happy path + ≥2 edge cases of different kinds + regression if bugfix (non-negotiable)
   - §5 Verification — exact shell commands executor will run
   - §6 Acceptance — done checklist (prefer verifiable criteria with commands)

   Append a footer — **mandatory**. The PLAN.md write itself goes through, but a hook then blocks task-file creation and the final push until this footer is present:
   ```
   ## Planner Report
   PLANNER_MODEL: <your exact model ID>
   ```

5. **Create `docs/AI_HANDOFF/tasks/TASK-001.md`, `TASK-002.md`...** from `_TEMPLATE.md`.
   Every task MUST have:
   - Spec references (SPEC.md section IDs this task implements)
   - Target Files (exact paths — no two tasks in same wave share a file)
   - Dependencies (`TASK-xxx` or `none` — wave structure inferred from this; a source delivery-order qualifier like "after import works" IS a dependency, name its source line)
   - Test Cases (Type | Name | Expected — ≥1 happy + ≥2 edge cases of different kinds; every Expected is ONE deterministic outcome, never "X or nothing")
   - Test Files (exact paths)
   - Verification Commands (runnable shell commands that run the tests — grepping a doc for a literal line such as `Coverage: N/N` is not evidence)
   - Acceptance Criteria (verifiable checklist)
   Missing any field → status `needs_breakdown`, never `ready`.
   Write every task file `Status: needs_breakdown` — `ready` is a verdict, not a default —
   and run the task-budget validator on each file as ONE simple command per task, from the
   project root, literal path, no `cd`, no loop, no shell variables, no pipes, no compound:
   ```
   node .claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-001.md
   ```
   Repeat the command per task file (eight tasks = eight separate calls). `VERDICT:
   needs_breakdown` → split further, or record a one-line dismissal in the task's
   `## Discussion`. Nothing is `ready` until P2.5 returns `Approved`.
   Right after each `VERDICT: ok`, record it from the tool itself with ONE simple command
   per task — `node .claude/ukit/index/task-budget-validator.mjs --record docs/AI_HANDOFF/tasks/TASK-001.md` — which re-validates and appends
   `Validator: ok <YYYY-MM-DD> <tool-version>` to that task's `## Discussion` thread
   (atomic temp-file + rename, existing BOM and line endings preserved, idempotent — a
   second run never duplicates the line — and it refuses a non-ok verdict, so a
   `needs_breakdown` file is never recorded). A dismissal stays a hand-written one-liner:
   `Validator: dismissed <YYYY-MM-DD> — <reason>`. Verdicts live on disk, not in session
   memory: compaction must not erase a gate.

6. **Update `docs/AI_HANDOFF/INDEX.md`** — one row per task, starting
   `status=needs_breakdown`; P2.5's `Approved` verdict is what sets `ready` (every
   unfinished item from the Phase 0 sweep is either a row here or superseded by a
   `-R<n>` recovery row). If the run ends before both gates completed (budget exhausted,
   command denied, interruption), the rows stay `needs_breakdown`, and INDEX.md and
   ACTIVE.md must say which gate is missing.
   Then **verify the write** (read back the new rows).

7. **Update `docs/AI_HANDOFF/ACTIVE.md`:**
   ```
   Cycle: <ID>   Date: <YYYY-MM-DD>   Base: <BASE>
   Goal: <1 sentence>
   Spec: docs/AI_HANDOFF/SPEC.md
   Tasks: <N> total
   Status: planning_done — ready for executor
   ```
   When the gates have not all passed, write the honest state instead:
   `Status: planning_incomplete — tasks not ready: <validator | plan review>` (a
   human-readable ACTIVE.md marker only — machine readers parse INDEX.md rows and
   task-file `- Status:` lines, never write `planning_incomplete` into those).
   Then **verify the write** (read back the `Status:` line).

8. **Write `ExitPredicate:` into `docs/AI_HANDOFF/RUN.md`** — the mechanical definition of
   done for this run: `all(<term>[,<term>...])` over `index:all-done`, `git:clean`,
   `file-exists:<relpath>` (default `all(index:all-done, git:clean)`). Written once,
   before iteration 1, and **never relaxed** — if the run cannot satisfy it, the plan is
   wrong, not the gate. Then **verify the write** (read back the `ExitPredicate:` line).

9. **Report:** task IDs, dependency graph, recovery/superseded tasks, any
   `needs_breakdown` tasks + reason.

### P2.5 — Independent plan review (strong model, separate agent)

**Loop cap — check first:** count completed reviewer verdicts in PLAN.md's `## Plan Review Log` = `### Round` entries that carry a `PLAN_REVIEW:` or verdict line (repair-only `### Repair <N>` / `### Escalation <N>` markers are NOT counted; 0 if the section doesn't exist yet).

- count = 0 → run the review below.
- count = 1 and the round returned `Issues Found` → planner revises once, then run **one** more review round.
- count ≥ 2 and no escalation recorded yet → **bounded escalation, once, without a human, in this run.** Record `### Escalation 1 — <reason>` in the Plan Review Log before the reviewer runs. The planner applies the outstanding findings with a **changed strategy** (different decomposition or task split, not a re-run of the same edit) and appends `### Repair <N> — changed strategy`. Then invoke `code-reviewer` **once more** as a fresh independent smart-tier review (new agent, no prior context) and append its verdict as `### Round <N>`.
- count ≥ 2 and an escalation is already recorded → the escalation is spent. No further reviewer round runs except the **Recovery exception** below. Do not wait: proceed to P3 for the tasks that are `ready`, and mark each still-flagged task `needs_breakdown` with its open finding named unless the Recovery exception runs.
  - `Approved` (escalation round or earlier) → proceed to P3 with the normal `PLAN_REVIEW: Approved by <reviewer model>` footer.
  - `Issues Found` after the escalation, or an escalation that cannot run → any task still carrying an open finding is `needs_breakdown` (never `ready`); the footer records `PLAN_REVIEW: Unresolved — round cap reached, findings applied without independent verification` (never `Approved`), and the Final Report names each `needs_breakdown` task with its open finding. Independent work on the other tasks continues in this run.
- Finding signature: each open finding is identified by `<location>` (the file and section or line the reviewer cites) plus its normalized claim (lowercased, whitespace collapsed, first 120 characters). The reviewer's verdict lists each finding with that location and claim, and after every verdict the planner appends `### Signatures Round <N>: <sig>; <sig>; …` to the Plan Review Log, so the set is persisted per plan.
- Non-progress rule: a repair whose open-signature set equals the previous round's `### Signatures` set is non-progress and goes straight to the Unresolved path. It is never retried in a loop and never reported as DONE. **Recovery exception (explicit, at most once per plan):** it runs only when the escalation is spent, the latest verdict is still `Issues Found`, the latest repair changed the signature set, and the Plan Review Log has no `### Recovery 1 — consumed` marker. Then, in order: (1) append `### Recovery 1 — consumed <YYYY-MM-DD>` before any other work; (2) run a root-cause investigation and a different decomposition (at most one further recovery round); (3) run one fresh independent review of the changed artifact and append its verdict as `### Round <N>`. The marker is never removed or re-created. If the marker already exists, or the signature set is unchanged, no further review runs: retain Unresolved with a precise diagnostic and continue with the other tasks. An owner conflict routes an owner decision.
- The Plan Review Log and `needs_breakdown` marks keep the open state visible, so no plan is left silently pending.

The gate still does its job: two independent opus passes plus one escalation pass shape the plan before a line of code is written.

**Claude Code — MANDATORY, do this before anything else in P2.5:** call the Agent tool with `subagent_type: "code-reviewer"` (omp: the `task` tool with `agent: "code-reviewer"`), passing `REVIEW_TARGET_TYPE=plan` and the paths to `docs/AI_HANDOFF/PLAN.md` AND `docs/AI_HANDOFF/SPEC.md`. This MUST be a separate agent invocation from P2's `handoff-planner` call (fresh context) — same-session self-review defeats the purpose of an independent gate.

1. Reviewer reads `SPEC.md` + `PLAN.md` plus the plan's sources, starting from the original: `SOURCE.md` (the verbatim original bytes; verify the recorded sha256 against them; for chat input, the durable verbatim message origin stands in for the file), then `LEDGER.md` (classification of every requirement), `NOTES.md` (optional source-only notes, when present; a missing note is caught because the chain starts at SOURCE, not at NOTES), the `tasks/TASK-*.md` files of the plan, and the current source the plan's Target Files touch (no diff, no executor report). It compares the chain SOURCE → classification (LEDGER) → tasks (acceptance and verification), and NOTES are checked against the same chain. Each `feasible`/`adapted` row maps to a task with acceptance and a verification command; it checks that every `feasible`/`adapted` row and every requirement not explicitly deferred, blocked, or classified as rejected/proposal/example is covered by a task with acceptance and verification, and checks Completeness / Consistency / Clarity / Scope / YAGNI plus the spec quality gate — every requirement testable, every fullstack layer covered, dependencies explicit, legacy sweep included, no vague instruction left ("improve UI" without defined behavior fails) — see `.claude/agents/code-reviewer.md` → Spec/Plan Review — and returns its verdict block; the planner appends it with `Edit` to PLAN.md's `## Plan Review Log` (new round entry, prior rounds kept).
2. `Issues Found` → route back to P2: `handoff-planner` revises `PLAN.md` and the affected `TASK-xxx.md` files to address every finding, then re-submit for one more P2.5 review round — subject to the loop cap above.
3. `Approved` → append `PLAN_REVIEW: Approved by <reviewer model>` to PLAN.md's `## Planner Report` footer. Before any flip, run the mechanical ready gate ONCE — `node .claude/ukit/index/ready-gate.mjs docs/AI_HANDOFF` — and require `READY_GATE: ok`; any `tasks not ready: …` / `index/task mismatch …` line names the exact gap to fix and re-run, and no task flips while it fails. That verdict is the second readiness gate: flip ONLY the tasks whose task file's `## Discussion` records `Validator: ok <date>` (or `Validator: dismissed <date> — <reason>`) to `Status: ready` in that task file and in `INDEX.md` — re-read each task file from disk to decide, never from session memory; a task without the recorded `Validator:` line stays `needs_breakdown` (a verdict held only in the session does not count) — and set ACTIVE.md to `Status: planning_done — ready for executor` — P3 and the I-phase only ever collect `ready` tasks, so a skipped flip stalls the whole run. Then proceed to P3.

> **For the human operator, on a tool with no agent support (Codex) — not an instruction to the model:** manually switch to the strong model in a **separate** chat/session from P2, paste PLAN.md, review using the Spec/Plan Review checklist in `.claude/agents/code-reviewer.md`.

### P3 — Commit the plan (lite model)

**Claude Code — MANDATORY:** call the Agent tool with `subagent_type: "ukit-small-task-maintainer"` (omp: the `task` tool with `agent: "ukit-small-task-maintainer"`) for this commit step (lite tier — haiku/unic-lite). Run:
```bash
git add -- <explicit assigned plan paths>
git commit --only -m "handoff: plan — <goal>" -- <explicit assigned plan paths>
```

Replace `<goal>` with the one-sentence goal from ACTIVE.md. This locks the plan in git before any implementation begins.

If the lite agent reports it has no shell/Bash tool (or its shell call is rejected), run the same two git commands yourself in the main session and continue — a missing shell on the sidecar lane is never a blocker for P3. Only `blocked` the run if the main session's own `git commit` fails.

> **For the human operator, on a tool with no agent support (Codex) — not an instruction to the model:** manually switch to the lite model for P2/P3.

---

## Phase 3 — Implement (code model)

### I1 — Setup + verify (lite model)

**Claude Code — MANDATORY:** call the Agent tool with `subagent_type: "ukit-small-task-maintainer"` (omp: the `task` tool with `agent: "ukit-small-task-maintainer"`) for I1. Ask it to read:
- `docs/AI_HANDOFF/ACTIVE.md` → get `Base: <BASE>`
- `docs/AI_HANDOFF/INDEX.md` → collect all `ready` tasks

Branch on the nonterminal states — never report-and-stop while work is nonterminal:
- `pending_review` tasks exist → route to R1/R2 (review), do not implement them.
- `changes_requested` tasks exist → route to the I-phase fix round for those tasks.
- `in_progress` / stale `blocked` tasks exist → apply the Recovery rule below (finish in place
  or supersede with `-R1`).
- No `ready` task but any of the above exists → continue the independent authorized work
  in the other branches; a blocked branch does not block unrelated tasks.
- Only when every task is `done`/`cancelled_superseded` (or dependency-blocked with a recorded
  reason) does this step end the wave with nothing to implement, and the run moves to R/F.

Verify working tree is clean after the plan commit:
```bash
git status   # must be clean — plan commit already done in P3
```

If the working tree is dirty, do not stop. Classify each dirty path first:
- **Run-owned** — a path the run itself wrote in this cycle (its PLAN/SPEC/task files, RUN.md,
  INDEX.md, ACTIVE.md, or a path listed in the task's `Target Files`). Only these are checkpointed.
- **Foreign dirty** — anything else (another owner's WIP, unrelated files). Never stage, commit, or
  revert it. Record it in RUN.md under `Foreign dirty:` and leave it in place.

Checkpoint only the run-owned paths, by explicit name, so the wave copy-back starts from a known
state without absorbing unrelated owner changes:
```bash
git add -- <run-owned paths>
git commit --only -m "handoff: checkpoint before implement" -- <run-owned paths>
```
Never `git add -A` (or `git add .`) for a checkpoint: it sweeps foreign dirty paths into the
run's commit.

### I2 — Infer wave groups

Read each `docs/AI_HANDOFF/tasks/TASK-xxx.md` for `Dependencies` field:
- Wave 1: tasks with `Dependencies: none` (or all deps already `done`)
- Wave N+1: tasks whose deps are all in Wave N or earlier
- Chain A→B→C = 3 waves of 1 task each (sequential)
- Independent A, B, C = 1 wave of 3 tasks (parallel)

**Conflict check — mandatory, before spawning any wave.** For every pair of tasks landing in
the same wave, compare their `Target Files` lists. If any file path appears in both, **resolve
it automatically — do not stop.** Keep the lower-numbered task in the current wave and push
the other one into the next wave by adding `Dependencies: TASK-<lower>` to its task file. Two
tasks that touch the same file are safe as long as they never run concurrently, and
serializing them is the one resolution that is always correct. Note the demotion in the wave
plan and in `RUN.md`.

This is the code-level safety net for the planner's own §2 Scope constraint (same-wave tasks
must not share a file) in case it slipped through review. Only mark a task `needs_breakdown`
if it is missing required fields — never merely for sharing a file.

**Batch each wave — mandatory.** Read `handoff.maxParallelAgents` from
`.ukit/storage/config.json`. A wave with more tasks than that is split
into consecutive batches of at most that many; finish one batch completely (including 3c
copy-back and worktree deletion) before starting the next. The cap counts child workers of ONE batch/review set, summed across roles (implementers and reviewers together); the main session is outside it, and it is not a session-wide limit. It is prompt-level guidance: no hook counts children, and the host's own concurrency limit is separate.

Never spawn a whole wide wave at once. Every background agent carries its own context
window, and each finished report is injected back into this session — a wave of 20+ is
the fastest way to blow the orchestrator's own context window, which kills the run and
leaves worktrees behind. Batching only ever narrows a wave, never reorders across waves.

### I3 — Execute wave by wave (code model agents)

**Claude Code — MANDATORY, do this before anything else in I3:** for each wave, call the Agent tool once per task **in the current batch** (in parallel, at most `handoff.maxParallelAgents`), each with `subagent_type: "feature-implementer"` (omp: the `task` tool with `agent: "feature-implementer"`, likewise invoked once per task in the batch, not once per wave). Do NOT implement the tasks yourself in the current session — this step is contracted to the code tier (sonnet/unic-code), which only the spawned agent's frontmatter model guarantees.

For each wave:

**3a — Create worktrees** (one per task, from the `<base-branch>` literal recorded at P2 — ACTIVE.md `Base:`):
Under `Worktree-Policy: existing-only`, raw worktree mutation and Agent isolation remain forbidden.
Only an explicit owner-authorized RUN.md entry such as
`Worktree-Allow: TASK-003 handoff/task-003 .worktrees/task-003 owner-20261025`
permits that frozen task through `node .claude/ukit/index/allocate-task-worktree.mjs <absolute-project-root> TASK-003`.
The helper exclusively records task/branch/path/claim/base before allocation under the claims lock;
an existing intent refuses reallocation even after failure. Resume only that task's verified retained
worktree; never repurpose/delete a tree, allocate reviewer/investigator trees, or infer cleanup permission.
Without this restricted policy, use the normal command:
```bash
git worktree add -b handoff/task-xxx .worktrees/task-xxx <base-branch>
```
(Omit `-b` when the branch already exists. One simple command per worktree — no variable,
no compound.)

**3b — Run the batch in parallel** — one code-model agent per task in the batch (at most `handoff.maxParallelAgents`), each in its own worktree. Each agent:
```
Read docs/AI_HANDOFF/tasks/TASK-xxx.md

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

Milestone commits INSIDE your own worktree (e.g. `handoff/task-xxx`) are REQUIRED by the
milestone protocol — see `## Milestone landing (mandatory)` in the feature-implementer
contract. Never commit outside your worktree, never push. Use `-m "milestone: <name>"`.
Copy-back diffs the working tree against base, so milestone commits do not affect it.

Executor Report (append to task file — do NOT touch INDEX.md):
  ## Executor Report
  EXECUTOR_TOOL: <tool>
  EXECUTOR_MODEL: <exact model ID — mandatory>
  EXECUTOR_SUBAGENT: <name or "-">
  RED_OUTPUT: <paste the actual failing-test output from step 1 — a claim like
               "confirmed" without pasted output is not acceptable>
  Verification Output: <paste full output>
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

Do NOT repeat RED_OUTPUT or verification logs in the returned message. They are already
written to the task file on disk, which is where the reviewer reads them from. Pasting
them back a second time is what blows up the orchestrator's context window and kills the
run mid-pipeline.
```

**3c — Land each task's work + hand off worktree state** (orchestrator, after each task reports):

Landing is **task-scoped, base-relative and receipt-backed** — never an ad-hoc cp loop.
`land-worktree.mjs` snapshots the source worktree's FINAL content against the immutable
`<base-branch>` head (committed milestone + staged + unstaged + nonignored untracked), so committed and
staged work is never dropped, deletions and rename origins are applied, and binary /
executable / symlink semantics and unusual filenames (space / newline / literal backslash)
survive. The helper refuses on any destination conflict, scope drift or identity drift
**before mutating anything** and writes no receipt on refusal.

For **PASS + EXECUTOR_MODEL present:**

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
   Scope = the exact task-approved target paths (both rename endpoints); the file is
   written outside the source worktree AND outside the target set. This is coordinator metadata,
   not task implementation: keep it in the docs benchmark directory so the main-session
   ownership guard remains intact.
2. Land with ONE simple command, literal paths:
   `node .claude/ukit/index/land-worktree.mjs --scope docs/AI_HANDOFF/benchmark/TASK-xxx-scope.json --receipt docs/AI_HANDOFF/benchmark/TASK-xxx-landing.json`
   — exit 0 → landed (receipt written); exit 2 → refused, both repos untouched; exit 1 →
   apply/receipt failure, source retained, never a success claim. Landing is self-fencing: it reads the destination claims store under the claims lock held through apply+receipt, and exits 2 `worker-not-terminated` while any delegated worker claim for the task remains (handback must release it; lease expiry does not), or `claims-unreadable`/`claims-busy` (fail closed). Never fabricate a claim or receipt to pass.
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

**Already-applied / divergent-history recovery:** normal landing steps above do not turn
all exit-0 helper results into landed status. `--adopt-applied` requires complete source
snapshot blob+mode equality. Where preserved task-record history differs, do not repeat a
known-failing adoption, copy metadata, omit scope, or fabricate a landed receipt. Explicit
owner-authorized recovery uses `--reconcile-metadata <proof-json> --preflight --scope
<scope-json> --receipt <new-json>` for ALL affected full scopes first, then the same command
without `--preflight`. File evidence is hash-pinned and colocated with the proof in its audit
directory; independently audit semantic provenance, which hashes alone cannot establish.
Consume `receiptKind: metadata-reconciliation`, `status: reconciled` only with
`completion:false`, `cleanupEligible:false` and matching current HEAD/snapshot/scope.
It resolves specifically verified integration-history debt, NOT task completion or normal
landing. Retain blocked status until independent current-source review and missing gates
justify progression; continue those gates on destination source without another equality
adoption attempt. No automatic pending_review/done, cleanup, archive or completion authority
comes from reconciliation. Preserve both histories and source worktrees; separate acceptance,
archive and cleanup gates and owner prohibitions remain binding.

For **FAIL:**
```bash
# Landing is refused by contract (no EXECUTOR_REPORT). Retain the worktree and branch
# as recovery evidence and mark it in INDEX.md:
#   status → in_progress for bounded fix/investigate, then replan if needed.
# Only an external blocker or genuine owner-decision conflict justifies blocked.
```

For **EXECUTOR_MODEL missing:**
```bash
# No model attestation → no landing authority. Retain the worktree and branch:
#   status → needs_executor_report
```

A refused or retained worktree keeps its source recovery evidence. Removal is a separate,
receipt-gated step (`cleanup-task-worktree.mjs`); it is never an unconditional forced
removal or branch deletion sitting on the same page as the landing.

**3d — Wave boundary: commit + context checkpoint** (orchestrator, after every wave)

A wave boundary is the only safe place to shed context, because everything of value is
already on disk (task files hold the full logs, git holds the code). Do all four, in order:

1. **Checkpoint the code — commit-if-advanced.** One commit per wave, so every wave is
   independently revertible — but only when the wave's diff advances the run's
   `ExitPredicate` (a task moved toward `done`, a required file appeared, the worktree
   got cleaner). A wave whose diff does not advance the predicate is **discarded**: its
   copied-back changes are reverted and nothing is committed. A plateau is not a stop —
   the run continues to the next wave or fix round; the predicate is never relaxed.
   ```bash
   git add -- <run-owned paths of this wave>
   git commit --only -m "handoff: wave <N> — TASK-00x, TASK-00y" -- <run-owned paths of this wave>   # foreign index entries stay unchanged
   ```
   Do not push here; the single push happens at R5.

2. **Update the run cursor** — rewrite `docs/AI_HANDOFF/RUN.md` with `Phase: I3`,
   `Cursor: wave <N> done`, `Next: wave <N+1>` (or `I4` if that was the last wave).
   Then **verify the write** (read back the `Phase:`/`Cursor:` lines).

3. **Collapse the wave in working memory.** From this point on, refer to the finished wave
   only by its one-line-per-task summary (`TASK-xxx PASS <files>`). Do not re-read the task
   files, do not restate executor reports, do not quote diffs from earlier waves. Anything
   the reviewer needs, the reviewer reads from disk itself.

4. **Check the pressure before spawning the next wave.** If a UKit context warning has fired
   this run, or the wave just finished involved more than ~5 agents, state one line —
   `context checkpoint: wave <N> collapsed, <M> tasks summarized` — and continue anyway. Do
   not ask the human to run `/compact`, and do not abandon the run. If the session is
   compacted or restarted for any reason, `RUN.md` plus the `SessionStart` resume hook bring
   the pipeline back exactly here.

With a ~200k window and per-task returns capped at 10 lines (3b), a wave of 10 tasks costs
the orchestrator roughly 100 lines instead of the thousands that pasted RED and verification
logs used to cost. That difference is what makes a multi-wave cycle finish in one run.

### I4 — Consolidate + update INDEX (lite model)

**Claude Code — MANDATORY:** call the Agent tool with `subagent_type: "ukit-small-task-maintainer"` (omp: the `task` tool with `agent: "ukit-small-task-maintainer"`) for I4. After all waves complete, ask it to:

1. Update `docs/AI_HANDOFF/INDEX.md`:
   - PASS tasks → `pending_review`
   - FAIL tasks → `in_progress` for bounded fix/investigate/replan; `blocked` only with a recorded external blocker or owner-decision conflict
   - EXECUTOR_MODEL missing → `needs_executor_report`
   Then **verify the write** (read back the updated status column).

2. Verify cleanup with the **retained-reason report** — not an only-main assertion:
   ```bash
   git worktree list           # every remaining .worktrees/* entry must be named in the retained-reason report
   git branch | grep handoff   # every handoff/* branch must be named in the retained-reason report
   git diff --stat             # summary of all uncommitted changes
   ```
   A **retained-reason report** names every surviving worktree/branch and why it stays
   (receipt missing, not approved, FAIL, missing model, dirty vs snapshot, unmerged
   history). Unexplained leftovers fail the gate; nothing is removed by force.

---

## Phase 4 — Review (strong model)

### R1 — Setup (lite model)

**Claude Code — MANDATORY:** call the Agent tool with `subagent_type: "ukit-small-task-maintainer"` (omp: the `task` tool with `agent: "ukit-small-task-maintainer"`) for the R1 reads. Ask it to read:
- `docs/AI_HANDOFF/ACTIVE.md` → get `Base: <BASE>`
- `docs/AI_HANDOFF/INDEX.md` → collect `pending_review` tasks

Run:
```bash
git status       # should show modified/new files, no handoff branches/worktrees
git diff --stat  # summary of all changes
```

Because 3d commits each wave, the changes under review are in **commits since the plan commit**, not only in the working tree. Resolve the review range once: run ONE simple command — `git log --format=%H --grep='^handoff: plan' -n 1` — and use the printed hash as a literal (`<plan-commit>`) everywhere below:
```bash
git diff <plan-commit>   # all handoff changes: committed waves + anything uncommitted
```

Classify the review by what the diff can show — an empty diff is NOT automatically "implement incomplete":
- **Product review** (the tasks change source/tests): an empty diff means implementation did not land. Re-enter Phase 3 from the run cursor with the remaining `ready` tasks.
- **Integration-evidence review** (the tasks verify behaviour, docs or runtime evidence without source edits): an empty diff is expected. Review the executor reports and the verification output on disk; a read-only evidence verdict is legitimate.
- **Status-only recording** (the task only moves status / records a verdict): an empty diff is expected. Write the status through the verify-the-write rule; do not edit source to make the diff non-empty.

Never make fake edits or fake tests to satisfy an empty diff, and never lower acceptance criteria to pass a review. Declaring P00 complete is not implied by any of the above. The review verdict and the original task acceptance are separate judgments: an integration-evidence review may approve the evidence chain while explicitly reporting product acceptance unmet or pending external observation — that report must not flip the product task to done — and a status-only recording is bookkeeping, never an independent review pass.

> Orchestrator (this session) handles the R1 guard check directly.

### R2 — Model isolation check (strong model, always first)

**Batch the review set — mandatory.** Read `handoff.maxParallelAgents` from `.ukit/storage/config.json`. If more `pending_review` tasks exist than that, split into consecutive batches of at most that many; finish one batch's verdicts (R2–R4, appended to each task file) before starting the next. The cap counts child workers of ONE batch/review set, summed across roles (implementers and reviewers together); the main session is outside it, and it is not a session-wide limit. It is prompt-level guidance: no hook counts children, and the host's own concurrency limit is separate.

**Claude Code — MANDATORY, do this before anything else in R2–R4:** for each batch, call the Agent tool once per `pending_review` task **in parallel** (at most `handoff.maxParallelAgents`), each with `subagent_type: "code-reviewer"` (omp: the `task` tool with `agent: "code-reviewer"`, likewise invoked once per task in the batch, not once per wave). Reviewers return the complete verdict block (≤30 lines), without shell writes; the orchestrator appends it with `Edit` to the task file, preserving prior rounds, before aggregation or status updates. No reviewer writes INDEX or task files; serial persistence avoids shared-write races. Do NOT review the diff yourself in the current session — this step is contracted to the strong tier (opus/unic-smart) and MUST differ from the executor's model, which only the spawned agent's frontmatter model guarantees.

The spawned reviewer agent reads `EXECUTOR_MODEL` from each task file `## Executor Report`:

| Executor model | Reviewer model | Action |
|----------------|----------------|--------|
| present, ≠ reviewer | present | proceed |
| present, == reviewer | present | **REFUSE** → `changes_requested`: "reviewer ≠ executor required" |
| missing / blank | any | **REFUSE** → `changes_requested`: "EXECUTOR_MODEL missing — re-run Phase 3" |
| "unknown" | present | proceed + flag: "executor model unverified — human confirm" |

### R3 — Re-run Verification Commands (strong model)

```bash
<each command from §Verification Commands across all pending_review tasks>
```

If any command fails → `VERDICT: CRITICAL` (`NEXT_STATUS_FOR_INDEX: critical_block`) for this task. This task's R4 write-up stops here — task-local, not run-local: the task enters the R4.5 auto-fix loop and the remaining batch tasks continue. Do NOT proceed to R4 for this task.

### R4 — Review unified diff + append verdict (strong model)

```bash
git diff <plan-commit>   # every handoff change: committed waves + working tree
git status              # overview of modified/new/deleted files
```

Review as one unified diff — correctness, regression risk, security, edge cases, maintainability. Cross-reference each task's intent in `docs/AI_HANDOFF/tasks/TASK-xxx.md`.

Stage gate (unic-decision): reviewers still generate findings; when `decisionPlane.families.review.stage` is not `off`, the emitted verdict goes through `node .claude/ukit/index/review-verdict.mjs` (`review.verdict.v1`; `--panel` for `review.panel-verdict.v1`/`review.finding-bucket.v1`) — the deterministic severity aggregate stays authoritative at `off` or on adapter failure.

Return the verdict for orchestrator persistence to each task file:
```
## Reviewer Verdict
VERDICT: APPROVED | APPROVED-WITH-MINOR | CHANGES-REQUESTED | CRITICAL
REVIEWER_MODEL: <your exact model ID>
EXECUTOR_MODEL: <from Executor Report>
REVIEW_KIND: product | integration-evidence | status-only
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

`VERDICT:` uses the aggregator's canonical hyphen vocabulary — underscore spellings (`changes_requested`, `critical_block`, `approved_with_minor`) parse to the same verdicts, so a blocking reviewer is never dropped as unparsed. `NOT_RUN` = the required re-run never executed in your session; `FAIL` = it executed and failed; either blocks approval. `N/A` is legitimate only when this review has no executable required checks (`command: -` or none) — an `N/A` beside a declared executable `command:` counts as `NOT_RUN`. `REVIEW_KIND` comes from the R1 classification; it scopes only the implementation-TDD evidence (new tests + RED_OUTPUT) — required executable checks and the task's original acceptance criteria are never waived, and approving an evidence review never marks product acceptance met.

Return this routing header followed by the complete verdict block above; the orchestrator persists the block with `Edit` before reading it back and advancing R4.5:
```
TASK: TASK-xxx
VERDICT: approved | approved_minor | changes_requested | critical_block
REVIEWER_MODEL: <exact model ID>
VERIFICATION_RERUN: PASS | FAIL | NOT_RUN | N/A (+ one-line reason)
BLOCKING: <one line per critical/important finding, or "none">
```
The return `VERDICT:` carries the NEXT_STATUS_FOR_INDEX vocabulary; the on-disk block's `VERDICT:` field uses the canonical hyphen vocabulary above.
Return actionable findings inside the bounded block, not the diff or raw verification logs.

### R4.5 — Auto-fix loop (max 2 rounds)

Any task with `changes_requested` or `critical_block` enters this loop. **Do not report to
the human and stop** — that is the single biggest reason a cycle used to stretch across days.

For round in 1..2:

1. Collect every task still not `approved`/`approved_minor`. If none, exit the loop.
2. Group them into waves exactly as I2 does (dependencies + the same auto-serializing file
   conflict rule). Spawn one `feature-implementer` per task **in parallel**, at most
   `handoff.maxParallelAgents`, each in a fresh worktree per 3a. Each agent gets:
   - the task file path (it reads its own `## Reviewer Verdict` from disk — do not paste
     findings into the prompt),
   - the instruction: fix every `critical` and `important` finding, leave `minor` alone
     unless trivially safe, keep the existing tests green, add a regression test for each
     critical finding, then re-run §Verification Commands and append a new
     `## Executor Report (fix round <N>)` to the task file.
   - the same ≤10-line return contract as 3b.
3. Copy back and delete worktrees per 3c. Commit the round:
   ```bash
   git add -- <run-owned paths of this round>
   git commit --only -m "handoff: fix round <N> — TASK-00x" -- <run-owned paths of this round>
   ```
4. Re-review **only the tasks touched this round**, in parallel, per R2–R4. A reviewer must
   still differ from the executor model, and still re-runs verification itself.
5. Update `INDEX.md` and `RUN.md`. If everything is now approved, exit the loop.

After round 2, any task still not approved is a local failure (NOT an external block): record
the failure and the attempted strategies in its `## Discussion` thread and carry it into the
Final Report. Route it to replan in the next cycle; never approve it by cap. **Every other task still
proceeds to R5** — one stubborn task must never hold the whole cycle hostage.

### R5 — Commit + push (orchestrator)

R4.5 has already run, so by this point every task is either approved or genuinely stuck.

Update `docs/AI_HANDOFF/INDEX.md`: approved tasks with acceptance met → `done`;
local failures remain `in_progress`/`changes_requested` with bounded recovery diagnostics.
Only an external blocker or genuine owner-decision conflict is `blocked`.

Commit whatever remains uncommitted (the per-wave commits from 3d are already in), then push
once — this is the run's only push:

```bash
git add -- <run-owned paths>
git commit --only -m "handoff: implement <goal>" -- <run-owned paths>   # skip if nothing left to commit
git push origin <base-branch>
```

Replace `<goal>` with the one-sentence goal from ACTIVE.md. Push only when the user's explicit
delivery scope authorizes it, and only within the host's permissions. A settings `allow` entry
is host configuration, not user authorization to publish, so it never licenses a push by itself.
Without explicit delivery scope the run commits locally and records "not pushed" in the Final
Report. Force-push stays denied, so any push can only fast-forward.

**If some tasks are `blocked`:** still push. The approved work is reviewed, tested, and
committed; withholding it helps no one, and the per-wave commits make any subset revertible.
Name the blocked tasks in the Final Report. Tasks that stayed `blocked` only because their
record was unrecoverable get the Phase 0 recovery treatment — `cancelled_superseded` plus a
`-R<n>` replacement — before the run may close.

Do NOT set `Phase: done` yet — Phase F still has to close the books.

---

## Phase F — Finalize: quiet period, docs, archive

### F1 — Quiet-period scan

Run the Phase 0 sweep again within the frozen assigned scope recorded in RUN.md
(ScopePlans/ScopeQueue, canonical assigned tasks and intended changes only). Do not import
`docs/TASKS.md`, history, late independent plans or unrelated dirty files.
`handoff.fullstack.quietScansRequired` (default 2) consecutive scans must each find:
no unfinished in-scope task, review/integration/delivery debt or uncommitted intended change.
Record each scan in RUN.md (`QuietScans: <n>/<required>`). In-scope findings reset the counter;
repair them through the normal pipeline. Independent out-of-scope work does not extend this run.

### F2 — Docs sync

Update only the docs the change actually touched: `docs/WORKLOG.md` (always — one entry
for the cycle), plus `docs/PROJECT.md` / `docs/CODE_MAP.md` / `docs/CHANGELOG.md` when the
cycle changed architecture, surface area, or shipped behavior. Record: behavior
implemented, API/schema/UI changes, migration steps, config changes, verification
evidence, rollback notes.

### F3 — Archive the cycle

When `handoff.fullstack.autoArchive` is true (default), archive only a genuinely completed
cycle. Pending, blocked, pending-review, changes-requested, pending-release or failed
integration work remains open. Task status alone cannot replace independent review,
integration and any owner-required release/consumer evidence. Do not archive to escape a gate.

1. Select a new unused `docs/AI_HANDOFF/ARCHIVE/cycle-<NN>/` for this completed cycle;
   never merge into an unrelated prior cycle. Record `Cycle: <NN>` and the recovery step in RUN.md;
   retain it after INDEX reset so the runtime checks this archive, not unrelated history.
   Move only its completed task records first, preserving PLAN.md, SPEC.md, LEDGER.md,
   SOURCE.md, NOTES.md (or equivalent classifications), amendments, reviews, verification
   and delivery evidence plus ACTIVE.md. Preserve queued and unrelated active records.
   BEFORE resetting INDEX.md, run
   `node .claude/ukit/runtime/resumable-run.mjs archive-cycle . <NN>`.
   Verify `ok: true`, the expected task IDs/statuses in `ARCHIVE/cycle-<NN>/INDEX.md`,
   and the preserved records. On snapshot failure retain the live INDEX and recovery
   cursor; investigate/fix, never reset or treat the failure as completion. Resume an
   interrupted move using that same recorded destination, not a new cycle or blind overwrite.
2. Never prune completed history or replace detailed evidence with a summary. Legacy
   lowercase `archive/` remains read-only provenance; do not silently migrate or reactivate it.
3. Only after the snapshot and evidence are verified, reset records wholly represented
   in that archive to templates and remove only their INDEX rows. Do not wildcard-delete
   task files or erase remaining open records. Verify each reset marker and retained ID.
   **Predicate terms:** evaluate the current assigned scope, not unrelated historical
   success. A finalized cycle is NOT run-all completion: unfinished frozen ScopeQueue
   blueprints still require the next cycle. Out-of-scope late creates and deliberate-future
   blueprints remain preserved, not silently admitted. When `ExitPredicate` contains
   `verify:pass`, run final verification through the shell in THIS session after the last
   edit (the receipt is per-session; a pipe without `pipefail` is unproven).
4. Commit only the enumerated run-owned docs/archive paths and tracked task deletions
   from the move (`git add -- <explicit run-owned paths>`). Foreign staged or dirty paths
   stay untouched; never an unscoped stage-all. Keep the recorded archive destination in
   RUN.md so completion verification and recovery use this cycle's evidence.

### F4 — Close the run

Only after the entire assigned scope is complete — canonical tasks, every unfinished
blueprint in frozen ScopeQueue, independent review, integration and required release/consumer
verification — set `Phase: done` in `docs/AI_HANDOFF/RUN.md`, disarm any watchdog job armed
at the start, and emit the Final Report below. A completed cycle with assigned queue work
remaining instead advances RUN.md to that next cycle; it does not close the run. Open local
recovery work retains its real phase and next diagnostic step, never a false completion.

   Then **verify the write** (read back `Phase: done`) — a lost cursor write
   leaves the next session resuming a finished run.

---

## Cleanup Verification (always)

Run at the very end of every cycle, regardless of outcome:

```bash
git worktree list           # every remaining .worktrees/* entry must be named in the retained-reason report
git branch | grep handoff   # every handoff/* branch must be named in the retained-reason report
git status                  # clean (fully approved + pushed) or expected partial state
```

Every remaining `.worktrees/*` entry and every `handoff/*` branch must be named in a
**retained-reason report**: receipt missing, not approved, FAIL, missing model, dirty vs
snapshot, unmerged history. Unexplained leftovers fail the gate.

If a lingering worktree carries a verified, independently approved receipt whose source
still matches the snapshot and is Git-clean, retire it through the shared helper — never by
forcing it:

```bash
# For each lingering task worktree with a verified receipt + approval:
node .claude/ukit/index/cleanup-task-worktree.mjs \
  --receipt <receipt-json> --approval <approval-json> --apply
# Anything without that authority is RETAINED and reported with its reason.
```

Re-run the assertions after cleanup to confirm the same named-retention state.

---

## Final Report

The ONLY legal first lines are:

```
HANDOFF FULLSTACK COMPLETE
```
or, when every remaining task shares one external blocker and no safe local work exists
(RUN.md set to `Phase: blocked` first):
```
HANDOFF FULLSTACK BLOCKED
```

Then the body:

```
  Cycle: <ID>
  Spec: docs/AI_HANDOFF/SPEC.md
  Tasks: <N> approved, <M> blocked
  Recovery/superseded: <TASK-xxx→TASK-xxx-R1, …> | none
  Newly assigned processed: <n> | none
  Quiet scans: <n>/<required>
  Fix rounds used: <0|1|2>
  Verification: <commands + results>
  Git: <K> wave commits + pushed to <branch>
  Docs updated: <files>
  Archive: docs/AI_HANDOFF/ARCHIVE/cycle-<NN>/ | not archived — <reason>
  Worktrees: all cleaned
  Branches: all cleaned
  Remaining tasks: NONE | <list>
  Blocked (needs you): <TASK-xxx — one-line reason> | none
```

A blocked report additionally lists: blocked tasks, exact blocker + evidence, attempted
fixes, local work completed, and the recovery instructions for the next session.

Then, as the last line of the run:

> Cycle finished. State is in git, `INDEX.md` and `RUN.md`; the next cycle continues from
> the cursor (a `/compact` is optional and never required, and never asked while assigned
> queue work remains).

Do not make a manual `/compact` mandatory at the cycle boundary; compaction is a host choice.
Asking at a cycle boundary costs nothing: all state is in git, `INDEX.md` and `RUN.md`, so a compacted or
brand-new session picks the next cycle up with no loss. Asking mid-cycle is forbidden — see
the Autonomy Contract.
