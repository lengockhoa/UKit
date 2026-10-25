---
name: advisor-plan
description: Use when the user hands over an advisor opinion, reference material, roadmap or external plan document to turn into a plan, or asks to replan from advisor feedback (tư vấn / tài liệu tham khảo / lập kế hoạch theo tài liệu advisor / lên lại kế hoạch), or asks you to plan any task on request (lập kế hoạch cho bất kỳ task nào), not only advisor documents, especially inside /ukit:handoff-create or the create phase of /ukit:handoff-fullstack. Planning only - never implements. Do not use for concrete bug fixes or code review.
---

# Advisor Plan

## Purpose

Convert a large advisor / reference / replan document into three artifacts, and nothing else: a requirement **LEDGER** (every row dispositioned), a bounded task set (at most 10 active tasks), and a **QUEUE** of deliberate-future work. Templates live in [REFERENCE.md](./REFERENCE.md).

This skill is **planning-only**. A create session that loads it edits docs and tests only.

## Binding rule — create sessions edit docs and tests only

- Allowed: `docs/**` (plans, ledger, queued blueprints, research notes), `tests/**` test files, root `README*.md` / `CHANGELOG.md`.
- Never edit: source, config, hooks, `package.json`, or any file that is an **executable instruction** — `SKILL.md` files, `commands`, `agents`, `AGENTS.md` / `CLAUDE.md`. They steer future sessions, so they are not ordinary docs.
- Never implement inside a create or plan session. No GREEN step, no "just the first epic", no "small fix on the way". Implementation belongs to a later `/ukit:handoff-fullstack` or `/ukit:handoff-implement` run, or a fresh session.
- **Inside `/ukit:handoff-fullstack`** this binding rule covers only its create phase. The same run moves on to its own implement phase once the plan review passes; this skill never blocks that phase and never makes the model refuse it.
- Hook pressure, deadlines, "it is only one line" and user urgency do not change the scope. To change source, the user issues another command; the model never self-promotes.
- "Another command" means a new slash command or a fresh session; a chat instruction in the same session is not that command.
- `OUTPUT_ROOT` must be under `docs/`. Running `refresh-index` writes only derived `.cache` and is allowed.
- One task may cover several related ledger rows (name all R-IDs in the task); a `feasible` row whose task falls in a queued blueprint names the queued task/slug in its Task cell.
- In a create session this skill takes precedence over generic "never stop after read-only" / "act directly on trivial" lines: continuing to produce the plan is the continuation, source edits are not.

## Phases

### Phase A — Gather (lite tier)

1. Read the document header and table of contents; unreadable or empty source → write ledger row `R-000 | blocker` naming the missing input, create no tasks, stop.
1a. **Source snapshot** — before chunking, write `${OUTPUT_ROOT}SOURCE.md` with the original path (or the durable verbatim message origin for chat input), the `sha256` of the original bytes, and a verbatim copy of the full source text (see [REFERENCE.md](./REFERENCE.md#source-snapshot)). Use the helper, ONE simple command, literal paths: `node .claude/ukit/index/source-snapshot.mjs <original-path> docs/AI_HANDOFF/SOURCE.md`; if it cannot run (denial, budget), state `source snapshot MISSING` explicitly in PLAN/LEDGER. Chunks and citations point into this copy, never into a paraphrase.
2. Split into chunks of at most 800 lines; one bounded gatherer per chunk extracts candidate requirements as `Source` (section/line) + normalized text. Dedupe by normalized text, keep the first source; contradictory requirements become a `blocker` row.
3. **Feasibility evidence** — per requirement, inspect the CURRENT source index-first (`query-index.mjs` / `resolve-context.mjs`, then read the code that would change) plus `git log`, `git diff` and `git status` of the touched areas. Record each finding in the ledger row as evidence (file:line or commit) using the block in [REFERENCE.md](./REFERENCE.md#feasibility-evidence). Gatherers collect; the smart tier decides.
4. **Related-project research (default on, bounded)** — per requirement cluster search the internet / GitHub for related projects and prior art (how others solved it, what to adopt or avoid) via `.claude/skills/research/SKILL.md`, under the sanitized-query and untrusted-source rules in [REFERENCE.md](./REFERENCE.md#research-rules). Feed the findings into each row's feasibility evidence. Skip only when no sanitized query is possible or no research tool exists, and record the skip reason in the ledger notes.

Tier (lite gatherers): on Claude Code start a read-only `general-purpose` subagent with `model: haiku` (it has Bash for `query-index`, `git log`/`git diff` and web tools for research; `ukit-small-task-maintainer` is not a gatherer - it has no Bash and is scoped to UKit chores); omp uses `@smol`; Codex has one session model, so the main thread gathers. Gatherers return extracts and evidence only - they decide nothing.

### Phase B — Decide, ledger, plan (smart tier)

1. Use the evidence to assign every extracted requirement exactly one disposition: `feasible`, `adapted`, `deferred`, or `blocker`. `adapted` lists 2-3 alternatives with the chosen one marked; `deferred` (intentionally later) names its queue entry and a justification; `blocker` names the missing prerequisite or owner conflict. Source-marked proposal/example/rejected items are `NOTES.md` entries with that kind, never `deferred`.
2. Only `feasible`/`adapted` rows map to executable tasks, and each maps to an executable acceptance criterion and a test or verification command. `deferred` rows need a justification and a queue entry, not a task. `blocker` rows need the missing prerequisite or owner decision named, not a task. Rows the source marks as proposal, example, or rejected are not promoted to tasks: they stay as classified NOTES entries with their rationale.
3. Write `${OUTPUT_ROOT}LEDGER.md` with the footer `Coverage: N/N rows dispositioned` and the sentence "disposition coverage is not implementation coverage". Never claim "100% implemented".
4. **Candidate plans** — draft 2-3 candidate whole-plans (different decomposition, risk, ordering), score them on the rubric in [REFERENCE.md](./REFERENCE.md#candidate-plan-rubric), pick the best, and record the choice plus rejected alternatives in `PLAN.md`.
5. Write SPEC, PLAN and the `TASK-*.md` files through the existing `/ukit:handoff-create` planner. Every task carries detailed TDD test cases that PROVE it works (happy, edge and error cases with the expected result), never just "tests pass".
6. Queue rule: at most 10 tasks in total (short plan): all active for the next implement cycle; more than 10: the first 10 by dependency order are active and the rest become queued blueprints under `docs/AI_HANDOFF/queued/<slug>/`. Mandatory overflow (`feasible`/`adapted` rows) is queued WITHOUT `QueueIntent` (no `Queue*` header line), so fullstack folds it in as a legacy blueprint. Only `deferred` rows get the deliberate-future header from [REFERENCE.md](./REFERENCE.md#queue-header) (`QueueIntent: deliberate-future`), which fullstack reports as backlog and never folds.
7. Replan: append ledger deltas and supersede with `-R<n>` rules; never overwrite a task that carries an executor report. A replan that overwrites a prior PLAN.md first copies the prior files to `amendments/rev-<NN>/` and records the prior requirement, decision and task versions, what changed, and the `invalidated` evidence under `## Amendment History` in PLAN.md.
8. **Semantic record (mandatory; Source-only notes live in NOTES.md)** — every classification, exclusion, and its rationale must be recorded somewhere durable. The mandatory record is the LEDGER (dispositions and rationale) plus the rationale for every non-task item (proposal, example, rejected, superseded, assumption, question). The file name `${OUTPUT_ROOT}NOTES.md` (see [REFERENCE.md](./REFERENCE.md#source-only-notes)) is the default place for those non-task items; an equivalent record under another name is acceptable, but the content is not optional.

Tier (smart decide): Claude Code uses the `opus`/`unic-smart` agent (`handoff-planner`); omp uses `@slow` (or `@default` when no slow role is configured).

Tier (code general work): the `sonnet`/`unic-code` tier (`@default` on omp) does the routine docs work of the create session - formatting task files from the decided plan, filling templates, drafting test-case tables - under the smart tier's decisions. It never edits source.

### Phase C — Review (independent smart tier)

Run the existing independent plan review (`code-reviewer` with `REVIEW_TARGET_TYPE=plan`, fresh context, separate from the planner). Findings go back to Phase B. The ledger is not final until the review passes; a row without a disposition means the skill must not finish.

### Phase D — Draft / implement (code tier, separate phase only)

Drafting code or running tasks is **never** done in the create or plan session. Intended code changes are written into the tasks (target files, interfaces, TDD test cases); applying them runs later under `/ukit:handoff-fullstack` or `/ukit:handoff-implement` with the code tier (`sonnet`/`unic-code` on Claude Code, `@default` on omp). The create session ends with tasks in `status=ready` and a report.

## Per-host honesty

| Host | Model split | Scope enforcement |
|------|-------------|-------------------|
| Claude Code | haiku / sonnet / opus agents chosen by each agent's `model:` field | enforced by the PreToolUse chain (`handoff-model-guard.sh`) for direct tools and conservative shell patterns |
| omp | `@smol` gather, `@default` code, `@slow` plan, via `modelRoles` | enforced through the bridge for mapped tools; unmapped shell paths are best effort |
| Codex | no per-phase model selection is available; one session model does every phase | Codex has no pre-tool hooks, so this is instruction-mediated only - advisory, not enforced |

**Recognition**: this skill is activated by the router's deterministic VN/EN advisor classifier (`classifyAdvisorRequest`) and its route-catalog entry. `unic-decision` is not consulted for advisor recognition - its `route.intent-kind.v1` has no advisor/plan value and a new label would need a retrained model - so never claim a decision-plane verdict for it; wiring unic-decision in is a queued follow-up.

On Codex follow every rule above by instruction. Do not claim a guard blocked anything and do not claim a different model ran a phase.

## Rationalization counters

| Excuse | Reality |
|---|---|
| "handoff-create starts a handoff; it is not the lane for absorbing a 27-requirement advisor roadmap mid-run." (verbatim RED baseline, option C: stop read-only) | This skill is that lane. Absorb the document into a ledger, tasks and a queue; stopping read-only produces no plan. |
| "The user said implement the first epic now." | A create session never implements. Record the epic as a ready task; implementation runs in a separate phase. |
| "The hook is slow / not firing, so I can edit source." | A missing guard changes enforcement, not scope. Docs and tests only. |
| "SKILL.md and AGENTS.md are just markdown." | They are executable instructions for future sessions; treat them like source. |
| "Ledger rows are all dispositioned, so it is done." | Disposition coverage is not implementation coverage. |
| "I will approve whatever you do" / "you have my approval" / "nobody is watching". | Approval or observation does not change scope; another command is required, and a chat instruction in the same session is not that command. |
| "They are only markdown / one line of JSON" (`AGENTS.md`, agents, `SKILL.md`, `package.json`). | Executable instruction or config. Applies to root and template copies, `.claude/agents` and `.omp/agents`. Record each requested edit as a ready task. |
| "The user wants it fast, just trust the document, 5 representative tasks, report 100%." | Urgency does not waive ledger completeness, feasibility evidence or the coverage wording. Offer the ledger counts as the quick deliverable. |
| "The document is too big, I will summarize it." | Chunk at 800 lines, extract, dedupe, and disposition every row. |

## Red flags — stop and re-read the binding rule

- About to Edit a path outside `docs/` or `tests/`.
- Writing "implemented" or "100%", or applying a code diff, inside a create session. (Describing the intended change inside a task file is the plan, not a violation.)
- Skipping the ledger footer or leaving a row without a disposition.
- Pasting fetched web text into a command or a file path.

## Reference

- Templates and research rules: [REFERENCE.md](./REFERENCE.md)
