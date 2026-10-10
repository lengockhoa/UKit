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
> **NO git commit. NO git push.** This phase only writes docs files. No code changes.

## Planning-only contract — this command never implements

`/ukit:handoff-create` produces **SPEC.md, PLAN.md, and decomposed task files under
`docs/AI_HANDOFF/` — nothing else.** It never edits product code, never launches an
executor, and never escalates itself into implementation. Long plans are simply
**queued**: after Step 2.5 the command stops with the tasks in `status=ready`, and
implementation waits for an explicit human action.

This holds even when `docs/AI_HANDOFF/RUN.md` already carries an unfinished
handoff-fullstack cursor. Running this command **makes the session's handoff intent
planning**, so the Stop gate and the SessionStart compact/resume hook both keep quiet
until the human explicitly resumes.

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

**Explicit abandonment is the only way to replace a live run.** Only when the human
explicitly says to abandon/clear the current run, first run `/ukit:handoff-clear`
(sets `Phase: done` / removes `RUN.md`), then plan against the canonical files. A mere
mention of the new work is not abandonment — absent that explicit instruction, always
take the queued path.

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
  `git diff` and `git status` of the touched areas. Gatherers decide nothing.
- **Phase B — decide (smart tier):** write the LEDGER at `${OUTPUT_ROOT}LEDGER.md` — every
  requirement gets exactly one disposition (`feasible`/`adapted`/`deferred`/`blocker`); the
  footer reads `Coverage: N/N rows dispositioned`; note that
  disposition coverage is not implementation coverage. Draft 2-3 candidate plans, score them, pick the best and record
  the rejected ones in `PLAN.md`. Every task carries detailed TDD test cases (happy, edge,
  error with expected results) that prove it works.
- **Phase C — review:** the independent plan review in Step 2.5.
- **Phase D — implement (code tier, separate phase):** never in this session; it runs later
  under `/ukit:handoff-fullstack` or `/ukit:handoff-implement`.
- **Queue threshold:** at most 10 tasks in total: all active (`ready`). More than 10: the
  first 10 by dependency order are active and the rest become queued blueprints under
  `docs/AI_HANDOFF/queued/<slug>/` whose `HANDOFF.md` header carries
  `QueueIntent: deliberate-future`. Queue contract: the header also carries `QueueOrder: <int>`
  (drain order, lowest first), `QueueDrain: separate-backlog` and `QueueSource: <R-IDs/epics>`;
  `/ukit:handoff-fullstack` reports such a blueprint as `Backlog: <slug>`, never folds it into
  the current cycle, and drains it only when the human names the slug (one blueprint per invocation).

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

---

## Step 1 — Read context (lite model)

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
   a short kebab name for this work), write ONLY there, and skip steps 1, 6 and 7 — the
   canonical `RUN.md`/`INDEX.md`/`PLAN.md`/`SPEC.md`/`ACTIVE.md`/`tasks/` stay untouched.
   Otherwise `OUTPUT_ROOT = docs/AI_HANDOFF/`. Everything below writes under `OUTPUT_ROOT`.

1. Check INDEX.md task statuses (canonical root only — skip when the live-run guard routed
   you to the queued root):
   - All tasks are `ready` (planning only) → **re-run allowed**: overwrite PLAN.md and TASK-xxx.md freely — this is iterative refinement.
   - Any task is `pending_review`, `changes_requested`, `merge_conflict`, or `blocked` → **do not overwrite**: that cycle is mid-flight and its task files carry executor reports and verdicts. Report which tasks are in flight and point the human at `/ukit:handoff-review` (to finish the cycle) or `/ukit:handoff-clear` (to abandon it). Planning is the one phase where stopping is correct — there is nothing safe to do automatically here.
   - No tasks → fresh cycle, proceed normally.

2. Resolve base branch:
   ```bash
   BASE=$(git symbolic-ref --short HEAD)
   ```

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
   - Dependencies (`TASK-xxx` or `none` — wave structure inferred from this, not stored separately)
   - Test Cases (Type | Name | Expected — ≥1 happy + ≥2 edge cases of different kinds)
   - Test Files (exact paths)
   - Verification Commands (runnable shell commands)
   - Acceptance Criteria (verifiable checklist)
   Missing any field → status: `needs_breakdown`, never `ready`

6. Update `${OUTPUT_ROOT}INDEX.md` — one row per task, `status=ready`. **Skip entirely when
   the live-run guard routed you to the queued root** — a blueprint carries no runnable
   `ready` row; its `HANDOFF.md` activation notes are the record instead.

7. Update `ACTIVE.md` (canonical root only — **skip when queued**; the queued blueprint's
   `HANDOFF.md` replaces it):
   ```
   Cycle: <ID>   Date: <YYYY-MM-DD>   Base: <BASE>
   Goal: <1 sentence>
   Spec: docs/AI_HANDOFF/SPEC.md
   Tasks: <N> total
   Status: planning_done — ready for executor
   ```
   Note: wave structure is inferred from task Dependencies fields — not stored here.

8. Report: task IDs, dependency graph, any `needs_breakdown` + reason — and, when queued,
   the `OUTPUT_ROOT` path plus why it was queued (the live run it must not disturb).

> **For the human operator, on a tool with no agent support (Codex) — not an instruction to the model:** manually switch to the strong model, execute steps 0–8 above yourself.

---

## Step 2.5 — Independent plan review (strong model, separate agent)

**Loop cap — check first:** count `### Round` entries in PLAN.md's `## Plan Review Log` (0 if the section doesn't exist yet).

- count = 0 → run the review below.
- count = 1 and the round returned `Issues Found` → planner revises once, then run **one** more review round.
- count ≥ 2 → do NOT invoke the reviewer again, and do not stop. Have the planner apply every outstanding finding directly to `PLAN.md` and the affected `TASK-xxx.md` files, append `### Round <N> — findings applied without re-review` listing what changed, then finish.

Two independent strong-model passes shape the plan before any code is written — that gate is
intact. What it no longer does is hand a stalled plan back and wait.

**Claude Code — MANDATORY, do this before anything else:** call the Agent tool with `subagent_type: "code-reviewer"` (omp: the `task` tool with `agent: "code-reviewer"`), passing `REVIEW_TARGET_TYPE=plan` and the paths to `${OUTPUT_ROOT}PLAN.md` AND `${OUTPUT_ROOT}SPEC.md` (canonical root, or the queued root when one was chosen). This MUST be a separate agent invocation from Step 2's `handoff-planner` call (fresh context) — same-session self-review defeats the purpose of an independent gate.

1. Reviewer reads `SPEC.md` + `PLAN.md` (no diff, no task files, no executor report), checks Completeness / Consistency / Clarity / Scope / YAGNI plus the spec quality gate — every requirement testable, every fullstack layer covered, dependencies explicit, no vague instruction left — see `.claude/agents/code-reviewer.md` → Spec/Plan Review — and appends its verdict to PLAN.md's `## Plan Review Log` (new round entry, prior rounds kept).
2. `Issues Found` → route back to Step 2: planner revises `PLAN.md` and the affected `TASK-xxx.md` files to address every finding, then re-submit for another Step 2.5 review (this becomes the next round). Do NOT commit or hand off to executor on `Issues Found`.
3. `Approved` → append `PLAN_REVIEW: Approved by <reviewer model>` to PLAN.md's `## Planner Report` footer, then proceed.

> **For the human operator, on a tool with no agent support (Codex) — not an instruction to the model:** manually switch to the strong model in a **separate** chat/session from Step 2, paste PLAN.md, review using the Spec/Plan Review checklist in `.claude/agents/code-reviewer.md`.

---

**Next:** the plan is complete and every task is `ready` (queued — nothing has been
implemented). To start implementation, the human runs `/ukit:handoff-implement` for the
plan-only flow, or `/ukit:handoff-fullstack` to drive plan → implement → review as one
one-shot pipeline. This command does not do either on its own.

When a live fullstack run forced the plan into `docs/AI_HANDOFF/queued/<slug>/`, that
blueprint is dormant: `/ukit:handoff-fullstack` sweeps it into the canonical plan once the
current run is closed (or the human explicitly abandons it with `/ukit:handoff-clear`),
copying the queued tasks into `tasks/` at that point — exactly like any other queued
blueprint. Nothing is dropped, and nothing is auto-implemented before then.
