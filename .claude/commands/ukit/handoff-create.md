# /ukit:handoff-create — Phase 1 + 2: Plan

**Role: PLANNER**
**Tool: any** (Claude Code / Codex / omp — your choice)
**Model split:**
- Read/understand → lite model (haiku · unic-lite · cheapest available)
- Write plan + tasks → strong model (Opus · unic-smart · strongest available)

> **omp model tiers:** the tiers above map to `.omp/config.yml`'s `modelRoles`, referenced from agent frontmatter as `@smol` / `@default` / `@slow`.

## Problem / feature
$ARGUMENTS

> **Can be run multiple times.** If the plan or tasks aren't satisfactory after the first run, re-run `/ukit:handoff-create` to refine until the plan is good — as long as no task has been implemented yet.
> **NO git commit. NO git push by default.** This phase only writes docs files. No code changes. The
> one exception is the owner-authorized docs publication below: an explicit owner message in this
> session may authorize a **docs-only** `git commit` / `git push`, which the guard still verifies —
> source, mixed or out-of-scope file sets are denied, and publication never activates the backlog.

## Planning-only contract — this command never implements

`/ukit:handoff-create` produces **SPEC.md, PLAN.md, and decomposed task files under
`docs/AI_HANDOFF/` — nothing else.** It never edits product code, never launches an
executor, and never escalates itself into implementation. Long plans are simply
**queued**: after Step 2.5 the command stops with every task `ready` — which is a
verdict, not a default: tasks are born `needs_breakdown` and only flip to `ready` after
the task-budget validator (`VERDICT: ok`) AND the independent plan review (`Approved`)
both pass (see Step 2.5). If a gate never ran (budget, denial, interruption), the tasks
stay non-ready and the state files say so, and implementation still waits for an explicit
human action.

This holds even when `docs/AI_HANDOFF/RUN.md` already carries an unfinished
handoff-fullstack cursor. Running this command **makes the session's handoff intent
planning**, so the Stop gate and the SessionStart compact/resume hook both keep quiet
until the human explicitly resumes.

### Owner-authorized docs publication — the only git exception

`git commit` / `git push` in a create session require BOTH of:

1. **An affirmative owner ORDER, per operation** — an explicit message from the human owner
   in THIS session's transcript naming BOTH the exact operation and the docs scope (e.g.
   "commit the docs" authorizes commit only; "push the docs to origin" authorizes push
   only). The latest decisive owner text per op wins: a later "don't push yet" revokes.
   Questions ("why did push fail?"), history ("the push failed yesterday"), wholly quoted
   text, foreign-session/sidechain turns, assistant prose, tool output, and this command's
   own "NO git commit" text never authorize (and never revoke).
2. **A strictly verified docs-only operation** — one pure `git commit`/`git push` (no
   `;`/`&&` chains, no `-C`/`-c`/`--git-dir`/`--work-tree` redirects, no
   `--force`/`--mirror`/`--all`/`--tags`/`--delete`/`-a`/`--amend`/`--no-verify`, no
   `src:dst` refspecs) where every staged file (commit) or every outgoing commit's files
   (push — commits are inspected with rename detection off, not the net diff) is a docs
   path holding a regular file (symlinks and submodules are rejected). Denied even with
   authorization: source or mixed sets, tests-only sets, an empty index, pushes whose
   destination cannot be pinned to the verified upstream, and widening/redirecting config
   (`push.default` beyond simple/current/upstream, `push.followTags`, `remote.*.mirror`,
   `remote.*.push`, `remote.pushDefault`, `branch.*.pushRemote`). A first push of a NEW
   remote branch is possible only as `git push -u <remote> <branch>` with an owner order
   that explicitly says create/new; every commit between the remote default head and the
   branch must be docs-only. Any failed verification step denies — nothing is allowed on
   an unreadable repository state.

Publication moves bytes, not the backlog: it never runs the ready gate, never flips task
statuses, and never folds a queued blueprint into a cycle.

### A live fullstack run is never overwritten — the new plan is QUEUED

Before writing anything, read `docs/AI_HANDOFF/RUN.md`. If it exists and its `Phase:`
is **not** `done`/`blocked`, a fullstack run is live and owns the canonical plan:

- **Never touch** `RUN.md`, `INDEX.md`, `PLAN.md`, `SPEC.md`, `ACTIVE.md`, or
  `tasks/TASK-*.md`. Overwriting them — which the "all tasks are `ready`" rule below
  would otherwise allow — destroys in-flight tasks, executor reports and verdicts.
- Write the whole new plan under the **queued path** instead:
  `docs/AI_HANDOFF/queued/<slug>/` — `SPEC.md`, `PLAN.md`, `INDEX.md`, `HANDOFF.md`
  (activation notes: what it depends on, when to start) and `tasks/`. This is a
  blueprint, not a runnable cycle: no `tasks/TASK-*.md` row is created and nothing is
  executed.
- Report the queued path; the live run continues untouched.

**Explicit abandonment never overwrites an unfinished canonical run.** Only when the human
explicitly says to abandon/clear the current run, first run `/ukit:handoff-clear`, which
sets `Paused: yes` in `RUN.md` and keeps its actual phase and scope; a later explicit `/ukit:handoff-fullstack` lifts it (`Paused: no`, read back, Phase/scope untouched). Recording the
cancellation reason and next recovery action (it never sets `Phase: done` and never erases
`RUN.md`). The paused canonical files are still unfinished: the new request is written under
the queued root `docs/AI_HANDOFF/queued/<slug>/` and the canonical task files, INDEX, and
SPEC/PLAN are not overwritten. A mere mention of the new work is not abandonment — absent
that explicit instruction, always take the queued path.

### Planning-only output root (decided here, passed to the planner)

The planner writes to exactly ONE root, chosen above: the **canonical root**
`docs/AI_HANDOFF/` when no run is live, else the **queued root**
`docs/AI_HANDOFF/queued/<slug>/`. Pass it to the planner as its planning-only output
root; the planner writes nothing outside it and never launches an executor.

- To implement later: `/ukit:handoff-implement` (plan-only flow), or
  `/ukit:handoff-fullstack` (one-shot pipeline) — that explicit invocation reacquires
  ownership, resumes a live run, or sweeps a queued blueprint in once the run is closed.
- To abandon a paused run first: `/ukit:handoff-clear`.

### Write scope — documentation and tests only

This command may add or update **documentation** (`docs/**`, root `README*.md` /
`CHANGELOG.md`) and **tests**/testing files only. Inside `docs/` the guard still denies
script extensions (`docs/**/*.{sh,js,mjs,cjs,ts,py}`), any path with a hidden segment
(`docs/.x/...`) and extensions outside the doc allowlist (`.md .mdx .txt .json .yaml .yml
.png .svg`; e.g. `.html` is denied) — plan those as prose or a `.md` file instead. Under
`tests/` the guard likewise denies shell/runtime extensions (`.sh .ps1 .cmd ...`) and hidden segments. It must **never** edit source, config,
hooks, `package.json`, skills, commands, agents, or `AGENTS.md` / `CLAUDE.md` — those are
executable instructions for future sessions. There is no GREEN step and no escalation into
implementation: urgency, hook friction or "just one line" do not widen the scope; changing
source takes another command from the human.

Guard strength per host: **Claude Code** and **omp** enforce this through the PreToolUse
chain (omp via its bridge; unmapped shell paths are best effort). The guard checks the target
path of Write/Edit/MultiEdit/NotebookEdit and the file headers inside an `apply_patch` /
unified-diff body (`*** Add|Update|Delete File:`, `*** Move to:`, `diff --git`, `---`/`+++`);
a patch-like body with no parseable path is denied. Shell commands are a regex check, not a
parser: `node -e`, `python -c` and similar interpreter one-liners are an accepted gap. **Codex** has no pre-tool
hooks, so the rule is advisory there — instruction-mediated only. Codex also has no per-phase
model selection: never claim a guard blocked anything, or that a different model ran a phase.

### Advisor intake — large advisor / reference / replan documents

When the router flags advisor, reference-document or replan intent (or the human asks to plan
any task on request), load the `advisor-plan` skill; it adds no new slash command. It turns
the document into a LEDGER, a bounded task set and a queue, and never implements:

- **Phase A — gather (lite tier):** chunk the document, extract candidate requirements, and
  collect feasibility evidence from the **current source** (index-first) plus `git log`,
  `git diff` and `git status` of the touched areas. Gatherers decide nothing. Before
  chunking, persist the source verbatim with ONE simple command, literal paths (no `cd`, no
  compound):
  `node .claude/ukit/index/source-snapshot.mjs <original-path> docs/AI_HANDOFF/SOURCE.md`
  (under a queued root, pass that root's SOURCE.md path). It records the origin path, the
  sha256 of the original bytes and a byte-identical copy, and refuses to overwrite an
  existing snapshot. If it cannot run (denial, budget), `PLAN.md` and `LEDGER.md` must
  state `source snapshot MISSING` explicitly — never cite only a mutable path as the source.
- **Phase B — decide (smart tier):** write the LEDGER at `${OUTPUT_ROOT}LEDGER.md` — every
  requirement gets exactly one disposition (`feasible`/`adapted`/`deferred`/`blocker`); the
  footer reads `Coverage: N/N rows dispositioned`; note that
  disposition coverage is not implementation coverage. Material the source itself marks as
  proposal, example, or rejected (and explicit non-goals) is NOT `deferred` — `deferred`
  means intentionally-later work with a queue entry. Those items are `NOTES.md` entries
  with their kind (`proposal`/`example`/`rejected`), per the advisor-plan skill; forcing
  them into `deferred` queues non-work as backlog. Draft 2-3 candidate plans, score them, pick the best and record
  the rejected ones in `PLAN.md`. Every task carries detailed TDD test cases (happy, edge,
  error with expected results) that prove it works.
- **Plan count is a deliverable.** When the owner source states a number of plans or
  separate plans ("at least two plans", "plan A and plan B"), write that many real plan
  units in the Handoff-supported layout: the first plan under `OUTPUT_ROOT` (canonical
  SPEC.md/PLAN.md/tasks/, or the queued root when a run is live), each further plan as its
  own `docs/AI_HANDOFF/queued/<slug>/` blueprint with its own SPEC.md, PLAN.md, INDEX.md
  (rows `queued_blueprint`), HANDOFF.md and tasks/. Group labels ("group A/B") inside one
  PLAN.md never satisfy a stated count. Verify the count mechanically before reporting:
  `node .claude/ukit/index/plan-count.mjs docs/AI_HANDOFF <N>` (the planning root, the
  stated count) must print `PLAN_COUNT: ok (<found>/<N>)`. If the layout genuinely cannot
  carry the count, record an explicit owner-decision item (a `NOTES.md` `question` entry
  naming the decision) instead of silently collapsing it.
- **Phase C — review:** the independent plan review in Step 2.5.
- **Phase D — implement (code tier, separate phase):** never in this session; it runs later
  under `/ukit:handoff-fullstack` or `/ukit:handoff-implement`.
- **Queue threshold:** at most 10 tasks in total: all active (`ready`). More than 10: the
  first 10 by dependency order are active and the rest become queued blueprints under
  `docs/AI_HANDOFF/queued/<slug>/`. Only rows the LEDGER dispositions `deferred` (intentionally
  later) get a `HANDOFF.md` header carrying `QueueIntent: deliberate-future`. Overflow of
  `feasible`/`adapted` (mandatory) rows is queued **without** `QueueIntent: deliberate-future`,
  so the fullstack sweep still folds it in — mandatory work is never silently excluded as
  deliberate-future. Mandatory overflow carries none of the `Queue*` header lines; it is a legacy
  blueprint and is consumed like any other queued plan. Queue contract for the deliberate-future kind
  (LEDGER `deferred` rows only): the header also carries `QueueOrder: <int>` (drain order, lowest
  first), `QueueDrain: separate-backlog` and `QueueSource: <R-IDs/epics>`; `/ukit:handoff-fullstack`
  reports such a blueprint as `Backlog: <slug>` and never folds it into the current cycle; it drains
  only when the human names the slug (one blueprint per invocation).
- **Queue root:** always write blueprints under `docs/AI_HANDOFF/queued/` (canonical). If a legacy
  `docs/AI_HANDOFF/queue/` directory also exists, report it as a diagnostic in the planner report;
  never move, merge or migrate it automatically.
- **Retiring a blueprint:** a blueprint that is already delivered or replaced is marked, not deleted:
  `QueueIntent: superseded|stale` + `QueueSupersededBy: archive:cycle-NN[, …] | queue:<slug>`. The
  runtime verifies that provenance and fails closed (the blueprint keeps counting) when it cannot;
  see `docs/AI_HANDOFF/queued/README.md`.

Model split on Claude Code: haiku/`unic-lite` gathers, opus/`unic-smart` decides, and
sonnet/`unic-code` implements later; omp maps these to `@smol`/`@slow`/`@default`.

---

## Question Policy — this is the one phase that may ask

Planning is the **only** place in the handoff pipeline where asking the human is allowed, and
it is where every ambiguity must be burned off. Whatever is left unresolved here becomes a
guess during implementation, where nobody is available to correct it.

**Ask once, up front, batched.** Before Step 1, if the **Problem / feature** section above leaves a choice that changes
*what gets built* — not how — collect every such question into a **single** `AskUserQuestion`
call (max 4 questions, each with a `(Recommended)` first option). Then close the window.

Ask about: ambiguous scope boundaries, conflicting interpretations of the request, which
existing subsystem to extend versus replace, and any acceptance criterion you would otherwise
invent. Do **not** ask about: file layout, naming, test framework choice, library versions
already used in the repo, or anything the codebase or `docs/` already answers — resolve those
by reading, and record the resolution in `PLAN.md §3`.

Record every answer verbatim in `PLAN.md §1 Intent`. Downstream phases treat that section as
the human's own words and never re-ask.

**Headless / non-interactive** (`-p`/print mode, no interactive question tool, or an unattended
run): there is nobody to answer, so do not ask. Take each question's `(Recommended)` option,
record every defaulted choice in `PLAN.md §1 Intent` as `Assumed (headless): …`, and continue.
Ending the turn on a question with no plan written is a failed create.

After the batched call, run Steps 1–2.5 to completion without further questions.

## Step 0.5 — Source snapshot (before Step 1, every run)

When the problem statement comes from — or references — an original document on disk,
persist the source verbatim with ONE simple command, literal paths, BEFORE Step 1 reads
anything:

```
node .claude/ukit/index/source-snapshot.mjs <original-path> docs/AI_HANDOFF/SOURCE.md
```

(under a queued root, pass that root's SOURCE.md path literally). The helper refuses to
overwrite an existing snapshot (exclusive create), so a re-run never clobbers the recorded
bytes. If it cannot run (denial, budget, no file), PLAN.md — and LEDGER.md on the advisor
path — must state `source snapshot MISSING` explicitly — never cite only a mutable path as
the source. Chat-only input needs no snapshot: the durable verbatim message origin stands in
for the file (Step 2.5 item 1 reads it).

---

## Planning dispatch contract

For **all three planning dispatches** (context reader, planner, independent reviewer),
omit the `isolation` field entirely. Do not set it to `worktree`, `remote`, `null`, or
an empty string. Planning reads/writes belong to this checkout; it does not authorize
worktree allocation. This also applies to read-only context agents. On omp, omit the
corresponding isolation/worktree option; Codex without agents uses its existing
instruction-mediated path, not a new worktree.

Do not repeat or respawn a refused dispatch, change its writer, or manufacture a
fallback plan to satisfy Stop. Preserve the exact refusal and incomplete planning
state. A hook refusal is not a transient network error.

A **deterministic dispatch/init failure** (a field the host validator rejects, a refused
agent, an isolation refusal) is never retried with an unchanged payload: either apply the
refusal's own correction once — a genuinely different payload — and retry, or record the
refused state and move on; retry is legitimate only after the condition actually changed.
If the independent reviewer cannot be dispatched at all, do not review from the main
session and do not fabricate a verdict: keep the affected tasks `needs_breakdown` with the
missing gate named, unless the owner/policy explicitly authorizes a fallback.

## Step 1 — Read context (lite model)

Before this first context-agent call, omit the `isolation` field entirely.
Do not repeat or respawn a refused dispatch.

**Claude Code — MANDATORY, do this before anything else:** call the Agent tool with `subagent_type: "ukit-small-task-maintainer"` (omp: the `task` tool with `agent: "ukit-small-task-maintainer"`). Do NOT read these files yourself in the current session — this step is contracted to the lite tier (haiku/unic-lite), which only the spawned agent's frontmatter model guarantees. Ask the agent to:

1. Read `docs/AI_HANDOFF/INDEX.md` → current tasks + statuses (or "empty")
2. Read `docs/AI_HANDOFF/ACTIVE.md` → active cycle info (or "no active cycle")
3. Read `docs/AI_HANDOFF/RULES.md` → PLAN.md 6-section format + Task Gate required fields
4. Read `docs/AI_HANDOFF/tasks/_TEMPLATE.md` → task file structure
5. Read `docs/AI_HANDOFF/RUN.md` → its `Phase:` line (or "no run"). This decides the output root.
6. Return a compact summary. Do NOT write anything yet.

> **For the human operator, on a tool with no agent support (Codex) — not an instruction to the model:** manually switch to the lite model, run the steps above yourself, keep the summary in context.

---

## Step 2 — Write plan + tasks (strong model)

**Claude Code — MANDATORY, do this before anything else:** call the Agent tool with `subagent_type: "handoff-planner"` (omp: the `task` tool with `agent: "handoff-planner"`), passing it the Step 1 summary, the problem/feature description, and the **planning-only output root** (`docs/AI_HANDOFF/` when no run is live, else `docs/AI_HANDOFF/queued/<slug>/`) decided in the live-run guard below. Do NOT write PLAN.md or task files yourself in the current session — this step is contracted to the strong tier (opus/unic-smart), which only the spawned agent's frontmatter model guarantees. The planner never launches an executor.

Spawn it **without** `isolation: "worktree"` — the planner writes `docs/AI_HANDOFF/**` into this checkout, and an isolated worktree is discarded (its docs never arrive; the write guard also refuses worktree paths). If the planner replies with a verbatim `BLOCKED`/hook refusal, do NOT respawn it (or any other agent) for the same task: show that refusal to the user and stop — repeating it burns tokens and hits the identical wall (UKit's block circuit breaker flags the 3rd repeat).

The planner agent does the following (use Step 1 summary — do NOT re-read files):

0. **Live-run guard — decide OUTPUT_ROOT first (see "A live fullstack run is never
   overwritten").** If Step 1 reported `RUN.md` with a `Phase:` that is not `done`/`blocked`,
   a fullstack run is live: set `OUTPUT_ROOT = docs/AI_HANDOFF/queued/<slug>/` (`<slug>` =
   a short kebab name for this work; if that directory already exists, append `-2`, `-3`, … —
   never overwrite an existing blueprint), write ONLY there, and skip steps 1 and 7. Step 6
   writes the queued root's own draft `INDEX.md`, whose rows are `queued_blueprint`, never
   `ready`. The canonical `RUN.md`/`INDEX.md`/`PLAN.md`/`SPEC.md`/`ACTIVE.md`/`tasks/` stay untouched.
   Otherwise `OUTPUT_ROOT = docs/AI_HANDOFF/`. Everything below writes under `OUTPUT_ROOT`.

1. Check INDEX.md task statuses (canonical root only — skip when the live-run guard routed
   you to the queued root):
   - **Resume gates — `needs_breakdown` rows and PLAN.md without `PLAN_REVIEW: Approved`:**
     a previous create run ended before both gates passed. Never re-intake the request,
     do NOT re-run the advisor chain, and never overwrite the existing SPEC/PLAN/tasks on
     this path. Run only the missing gates on the existing plan: the per-task validator
     (`--record`, step 5 below) for every task still lacking its recorded `Validator:` line,
     and the Step 2.5 independent review. Flip per the ready gate only after both pass; if
     a gate cannot run, leave the statuses as they are and name the missing gate in
     INDEX.md and ACTIVE.md.
   - All tasks are `ready` (planning only) → **only an explicit amendment may overwrite**: when the human names the existing plan to refine: first copy every prior file (PLAN.md, SPEC.md, LEDGER.md, NOTES.md, SOURCE.md, tasks/TASK-*.md, when present) to the next unused `amendments/rev-<NN>/` under the same root (scan existing rev dirs and take max+1; never reuse or overwrite an existing rev dir). Then run the mechanical guard ONCE, naming every file you are about to rewrite — `node .claude/ukit/index/amend-guard.mjs docs/AI_HANDOFF PLAN.md SPEC.md` — and only an `AMEND_GUARD: ok` line lets the rewrite proceed (a queued root passes its own root path). The checker is mechanical — it verifies the `amendments/rev-<NN>` copy exists on disk — but its invocation is prose: no host hook runs it for you, so run it yourself before composing the revision. Then compose the revised PLAN.md in full: carry the existing `## Amendment History` forward and append this amendment's entry (prior review rounds and verdicts; prior requirement, decision and task versions with what changed and why; each change's `invalidated` evidence: tasks, executor reports, verdicts that no longer hold). Write the revised PLAN.md only after that entry is in the composed text, so the overwrite can never drop the history. An **independent new request** (a different goal, even when the old tasks are all `ready`) is NOT an amendment: write it under the queued root `docs/AI_HANDOFF/queued/<slug>/` and never overwrite the existing canonical plan.
   - Any task is `pending_review`, `changes_requested`, `merge_conflict`, or `blocked` → **do not overwrite** the in-flight cycle: its task files carry executor reports and verdicts. An **independent new request** is still planned and written under the queued root `docs/AI_HANDOFF/queued/<slug>/` (it is never refused for this reason); report which tasks are in flight and point the human at `/ukit:handoff-review` (to finish the cycle) or `/ukit:handoff-clear` (to abandon it). Only an explicit amendment of the in-flight plan is refused, with that pointer.
   - No tasks → fresh cycle, proceed normally.

2. Resolve base branch: run ONE simple command — `git symbolic-ref --short HEAD` — and use
   the printed branch name as a literal (`<base-branch>`) in ACTIVE.md's `Base:` line and in
   any later command. No assignment, no command substitution, no compound.

3. Write `${OUTPUT_ROOT}SPEC.md` — the detailed implementation spec (BẮT BUỘC before tasks).
   Follow `docs/AI_HANDOFF/SPEC.md`'s template sections (or `template_project/docs/AI_HANDOFF/SPEC.md`
   on a fresh tree): problem/context, goals, non-goals, user journeys, functional requirements
   with Given/When/Then + error cases, fullstack scope (backend, schema/migrations, API
   contract, UI+state, integration, security, performance, observability, deploy/rollback),
   data model, edge cases, test matrix, acceptance criteria, migration steps, open questions
   with chosen defaults, review checklist.

   The spec must be concrete enough that an executor implements it WITHOUT guessing: exact
   file paths, module names, API methods, statuses, schemas, validation rules, permissions,
   empty/error states, migration behavior, and test expectations. Open questions are
   resolved to a chosen default recorded inline — the plan phase is the only question
   window, so anything left "TBD" becomes a guess downstream.

4. Write `${OUTPUT_ROOT}PLAN.md` — all 6 sections mandatory:
   - §1 Intent — problem + success definition
   - §2 Scope — in / out of scope. **Add a constraint**: same-wave tasks must not modify the same file (prevents merge conflicts). If two tasks need the same file, make one depend on the other.
   - §3 Approach — solution, trade-offs, alternatives rejected
   - §4 Test Plan — happy path + ≥2 edge cases of different kinds + regression if bugfix (non-negotiable)
   - §5 Verification — exact shell commands executor will run
   - §6 Acceptance — done checklist (prefer verifiable criteria with commands)

   Append a footer — **mandatory**. The PLAN.md write itself goes through, but a hook then blocks task-file creation and the final push until this footer is present:
   ```
   ## Planner Report
   PLANNER_MODEL: <your exact model ID>
   ```

5. Create `${OUTPUT_ROOT}tasks/TASK-001.md`, `TASK-002.md`... from `_TEMPLATE.md`
   Every task MUST have:
   - Spec references (SPEC.md section IDs this task implements)
   - Target Files (exact paths — no two tasks in same wave share a file)
   - Dependencies (`TASK-xxx` or `none` — wave structure inferred from this, not stored separately; a source delivery-order qualifier like "after import works" IS a dependency, name its source line)
   - Test Cases (Type | Name | Expected — ≥1 happy + ≥2 edge cases of different kinds; every Expected is ONE deterministic outcome, never "X or nothing")
   - Test Files (exact paths)
   - Verification Commands (runnable shell commands that run the tests — grepping a doc for a literal line such as `Coverage: N/N` is not evidence)
   - Acceptance Criteria (verifiable checklist)
   Missing any field → status: `needs_breakdown`, never `ready`.
   Write every task file `Status: needs_breakdown` — `ready` is a verdict, not a default —
   and run the task-budget validator on each file you just wrote as ONE simple command per
   task, from the project root, literal path, no `cd`, no loop, no shell variables, no
   pipes, no compound:
   ```
   node .claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-001.md
   ```
   Repeat the command per task file (eight tasks = eight separate calls). `VERDICT:
   needs_breakdown` → split further, or record a one-line dismissal in the task's
   `## Discussion`. Nothing is `ready` yet — the review gate in Step 2.5 still applies.
   Right after each `VERDICT: ok`, record it from the tool itself with ONE simple command
   per task — `node .claude/ukit/index/task-budget-validator.mjs --record docs/AI_HANDOFF/tasks/TASK-001.md` — which re-validates and appends
   `Validator: ok <YYYY-MM-DD> <tool-version>` to that task's `## Discussion` thread
   (atomic temp-file + rename, existing BOM and line endings preserved, idempotent — a
   second run never duplicates the line — and it refuses a non-ok verdict, so a
   `needs_breakdown` file is never recorded). A dismissal stays a hand-written one-liner:
   `Validator: dismissed <YYYY-MM-DD> — <reason>`. Verdicts live on disk, not in session
   memory: compaction must not erase a gate.

6. Update `${OUTPUT_ROOT}INDEX.md` — one row per task. Canonical root: rows start
   `status=needs_breakdown`; set `ready` only in Step 2.5, after the validator passed each
   task (or a documented dismissal) AND the independent plan review returned `Approved`.
   If the run ends before both gates completed (budget exhausted, command denied,
   interruption), the rows stay `needs_breakdown`, and INDEX.md and ACTIVE.md must say
   which gate is missing.
   **Queued root: a draft index with `status=queued_blueprint` rows, never `ready`.** The queued
   blueprint's own `INDEX.md` and `tasks/` are a draft only: they are not canonical runnable
   admission. The "first 10 active" rule applies to the canonical root alone; a blueprint's tasks
   become runnable only when `/ukit:handoff-fullstack` folds them into `docs/AI_HANDOFF/tasks/`
   and the canonical `INDEX.md`. Its `HANDOFF.md` activation notes are the record of intent.

7. Update `ACTIVE.md` (canonical root only — **skip when queued**; the queued blueprint's
   `HANDOFF.md` replaces it):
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
   Note: wave structure is inferred from task Dependencies fields — not stored here.

8. Report: task IDs, dependency graph, any `needs_breakdown` + reason — and, when queued,
   the `OUTPUT_ROOT` path plus why it was queued (the live run it must not disturb).

> **For the human operator, on a tool with no agent support (Codex) — not an instruction to the model:** manually switch to the strong model, execute steps 0–8 above yourself.

---

## Step 2.5 — Independent plan review (strong model, separate agent)

**Loop cap — check first:** count `### Round` entries in PLAN.md's `## Plan Review Log` (0 if the section doesn't exist yet).

- count = 0 → run the review below.
- count = 1 and the round returned `Issues Found` → planner revises once, then run **one** more review round.
- Count completed reviewer verdicts = `### Round` entries that carry a `PLAN_REVIEW:` or verdict line (repair-only `### Round <N> — findings applied …` markers are NOT counted).
- count ≥ 2 and no escalation recorded yet → **bounded escalation, once, in this run.** Record the escalation in the log as `### Escalation 1 — <reason>` before the reviewer runs. The planner applies the outstanding findings with a **changed strategy** (different decomposition or task split, not a re-run of the same edit) and appends `### Repair <N> — changed strategy`. Then invoke the reviewer as a fresh independent smart-tier review (new agent, no prior context) and append its verdict as `### Round <N>`.
- count ≥ 2 and an escalation is already recorded → the escalation is spent. No further reviewer round runs except the **Recovery exception** below. Do not wait: continue the independent work (the other tasks, the queued requests), and mark each still-flagged task `needs_breakdown` with its open finding named unless the Recovery exception runs.
- Verdict `Approved` (in the escalation round or earlier) → append `PLAN_REVIEW: Approved by <reviewer model>` as in step 3 below.
- Verdict `Issues Found` after the escalation, or an escalation that cannot run → the planner applies the findings to the affected tasks only. Any task still carrying an open finding is `needs_breakdown` (never `ready`), and the footer reads `PLAN_REVIEW: Unresolved — round cap reached, findings applied without independent verification`, never `Approved`. The run then ends the planning step with that explicit state in the report; the `Plan Review Log` and the `needs_breakdown` marks name what is open. Nothing is left silently pending, and no later invocation is required to make progress.
- Finding signature: each open finding is identified by `<location>` (the file and section or line the reviewer cites) plus its normalized claim (lowercased, whitespace collapsed, first 120 characters). The reviewer's verdict lists each finding with that location and claim, and after every verdict the planner appends `### Signatures Round <N>: <sig>; <sig>; …` to the Plan Review Log, so the set is persisted per plan.
- Non-progress rule: a repair whose open-signature set equals the previous round's `### Signatures` set is non-progress and triggers the Unresolved path immediately; it is never retried in a loop and never marked DONE. **Recovery exception (explicit, at most once per plan):** it runs only when the escalation is spent, the latest verdict is still `Issues Found`, the latest repair changed the signature set, and the Plan Review Log has no `### Recovery 1 — consumed` marker. Then, in order: (1) append `### Recovery 1 — consumed <YYYY-MM-DD>` before any other work; (2) run a root-cause investigation and a different decomposition (at most one further recovery round); (3) run one fresh independent review of the changed artifact and append its verdict as `### Round <N>`. The marker is never removed or re-created. If the marker already exists, or the signature set is unchanged, no further review runs: retain Unresolved with a precise diagnostic and stop the loop. An owner conflict routes an owner decision.

Two independent strong-model passes shape the plan before any code is written, and the escalation
round gives one more fresh pass on anything still open. A stalled plan is never approved by the cap.

**Claude Code — MANDATORY, do this before anything else:** call the Agent tool with `subagent_type: "code-reviewer"` (omp: the `task` tool with `agent: "code-reviewer"`), passing `REVIEW_TARGET_TYPE=plan` and the paths to `${OUTPUT_ROOT}PLAN.md` AND `${OUTPUT_ROOT}SPEC.md` (canonical root, or the queued root when one was chosen). This MUST be a separate agent invocation from Step 2's `handoff-planner` call (fresh context) — same-session self-review defeats the purpose of an independent gate.

1. Reviewer reads `SPEC.md` + `PLAN.md` plus the plan's sources, starting from the original: `SOURCE.md` (the verbatim original bytes; verify the recorded sha256 against them; for chat input, the durable verbatim message origin stands in for the file), then `LEDGER.md` (classification of every requirement), `NOTES.md` (optional source-only notes, when present; a missing note is caught because the chain starts at SOURCE, not at NOTES), the `tasks/TASK-*.md` files of the plan, and the current source the plan's Target Files touch (no executor report, no diff). It compares the chain SOURCE → classification (LEDGER) → tasks (acceptance and verification), and NOTES are checked against the same chain. Each `feasible`/`adapted` row maps to a task with acceptance and a verification command. It checks that every `feasible`/`adapted` row and every requirement not explicitly deferred, blocked, or classified as rejected/proposal/example is covered by a task with acceptance and verification, that no feasible/adapted row lacks evidence, and Completeness / Consistency / Clarity / Scope / YAGNI plus the spec quality gate — every requirement testable, every fullstack layer covered, dependencies explicit, no vague instruction left — see `.claude/agents/code-reviewer.md` → Spec/Plan Review — and appends its verdict to PLAN.md's `## Plan Review Log` (new round entry, prior rounds kept).
2. `Issues Found` → route back to Step 2: planner revises `PLAN.md` and the affected `TASK-xxx.md` files to address every finding, then re-submit for another Step 2.5 review (this becomes the next round). Do NOT commit or hand off to executor on `Issues Found`.
3. `Approved` → append `PLAN_REVIEW: Approved by <reviewer model>` to PLAN.md's `## Planner Report` footer. Before any flip, run the mechanical ready gate ONCE on the output root — `node .claude/ukit/index/ready-gate.mjs ${OUTPUT_ROOT}` — and require `READY_GATE: ok` (every task marked `ready` carries a recorded `Validator:` line and PLAN.md carries `PLAN_REVIEW: Approved`; INDEX rows and task files agree). Any `tasks not ready: …` / `index/task mismatch …` line names the exact gap — fix it (re-run the validator with `--record`, finish the review, align the statuses) and re-run the gate; do not flip while it fails. This is the second of the two readiness gates: flip ONLY the tasks whose task file's `## Discussion` records `Validator: ok <date>` (or `Validator: dismissed <date> — <reason>`) to `Status: ready` in that task file and in `INDEX.md` — re-read each task file from disk to decide, never from session memory; a task without the recorded `Validator:` line stays `needs_breakdown` (a verdict held only in the session does not count) — and set ACTIVE.md to `Status: planning_done — ready for executor`.

> **For the human operator, on a tool with no agent support (Codex) — not an instruction to the model:** manually switch to the strong model in a **separate** chat/session from Step 2, paste PLAN.md, review using the Spec/Plan Review checklist in `.claude/agents/code-reviewer.md`.

---

**Next:** the plan is complete; every task is `ready` only when both gates passed (validator
`VERDICT: ok` per task + review `Approved`) — otherwise the tasks stay `needs_breakdown`
and INDEX/ACTIVE name the missing gate (nothing has been implemented either way). To start
implementation once the tasks are `ready`, the human runs `/ukit:handoff-implement` for the
plan-only flow, or `/ukit:handoff-fullstack` to drive plan → implement → review as one
one-shot pipeline. This command does not do either on its own.

When a live fullstack run forced the plan into `docs/AI_HANDOFF/queued/<slug>/`, that
blueprint is dormant: `/ukit:handoff-fullstack` sweeps it into the canonical plan once the
current run is closed (or the human explicitly abandons it with `/ukit:handoff-clear`),
copying the queued tasks into `tasks/` at that point — exactly like any other queued
blueprint. Nothing is dropped, and nothing is auto-implemented before then.
