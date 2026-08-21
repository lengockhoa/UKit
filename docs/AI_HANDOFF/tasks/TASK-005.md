# TASK-005 — `/ukit:*` command cross-runtime parity (Claude Code + omp)

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (Component A), §3 D8

## Goal

Make the `/ukit:*` slash commands delegate correctly on omp with the **same output quality** as on
Claude Code, by adding the omp `task`-tool equivalent alongside every existing Claude Code
`subagent_type` instruction — additively, without weakening the Claude Code path.

## Target Files

Six command templates plus their six active mirrors. **Both copies of each file must be edited and
must end byte-identical** — `tests/consistency/configDocsSync.test.js` asserts every
`templates/.claude/**/*.md` without `{{` matches its `.claude/**` copy.

| template | active mirror | verified `subagent_type:` sites |
|---|---|---|
| `templates/.claude/commands/ukit/handoff-create.md` | `.claude/commands/ukit/handoff-create.md` | 3 (lines ~42, ~56, ~122) |
| `templates/.claude/commands/ukit/handoff-fullstack.md` | `.claude/commands/ukit/handoff-fullstack.md` | 9 (lines ~89, ~102, ~163, ~173, ~188, ~237, ~359, ~379, ~403) |
| `templates/.claude/commands/ukit/handoff-implement.md` | `.claude/commands/ukit/handoff-implement.md` | 1 (line ~120) |
| `templates/.claude/commands/ukit/handoff-review.md` | `.claude/commands/ukit/handoff-review.md` | 1 (line ~55) |
| `templates/.claude/commands/ukit/handoff-clear.md` | `.claude/commands/ukit/handoff-clear.md` | 0 — **leave unmodified** |
| `templates/.claude/commands/ukit/handoff-status.md` | `.claude/commands/ukit/handoff-status.md` | 0 — **leave unmodified** |

**Total: 14 delegation sites, in four files.** `handoff-clear.md` and `handoff-status.md` contain zero
`subagent_type:` occurrences and must come out of this task byte-unchanged — editing them would dirty
two mirror pairs for no benefit (plan review Round 1, minor finding). `git diff --name-only` after
this task must not list either file or its mirror. `.claude/commands/ukit/handoff-fullstack.md` is additionally tracked
by git (the only tracked file under `.claude/`), so its edit shows up in the diff — that is expected.

### Required edit shape — additive only

Keep the existing Claude Code sentence, including the `**Claude Code — MANDATORY, do this before
anything else…**` imperative and the tier justification clause, **verbatim**. Append a parenthetical
naming the omp equivalent and the same agent:

```
… call the Agent tool with `subagent_type: "handoff-planner"` (omp: the `task` tool with
`agent: "handoff-planner"`), passing it …
```

Hard rules for this edit:

1. **Same agent name on both sides of every parenthetical.** The six names are a cross-runtime
   contract (§7); TASK-002 ports them unchanged, which is what makes this phrasing valid verbatim on
   both runtimes.
2. **Do not soften the imperative.** `MANDATORY`, `Do NOT … yourself in the current session`, and the
   `which only the spawned agent's frontmatter model guarantees` clause are load-bearing — they are
   what stops the orchestrator quietly inlining a step that was contracted to a different tier.
3. **Do not rewrite into runtime-agnostic prose.** Claude Code is the primary runtime; genericising
   the text degrades it (§3 D8, rejected alternative).
4. **Preserve the parallelism and batching instructions** (`at most handoff.maxParallelAgents`,
   "once per task in the current batch", "in parallel") — they apply identically on omp.
5. Where a step spawns N agents in parallel (`handoff-fullstack` I3 and R2–R4,
   `handoff-implement`, `handoff-review`), the parenthetical must make clear the omp `task` tool is
   likewise invoked once per task, not once per wave.
6. Surgical diff: no reflowing, no quote-style changes, no reordering of steps.

Also add, once per file that has delegation sites, a single short note that the model-tier contract
(lite / code / smart) is expressed on omp via `.omp/config.yml` `modelRoles` and referenced from
agent frontmatter as `@lite` / `@code` / `@smart`.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `every delegation site names both runtimes` | across the 6 command templates there are exactly 14 `subagent_type:` occurrences, and each one is followed within the same paragraph by an `agent:` occurrence — count of `subagent_type:` equals count of omp `task`-tool parentheticals | `templates/.claude/commands/ukit/*.md` |
| 2 | unit (happy) | `paired sites name the same agent` | for each site, the agent name inside `subagent_type: "X"` equals the name inside the paired `agent: "X"`; every X is one of the six contract names | same |
| 3 | unit (happy) | `tier contract is stated per file` | each of the 4 files with delegation sites mentions `modelRoles` and at least two of `@lite`/`@code`/`@smart` | same |
| 4 | edge — **byte-level mirror** | `templates and active copies stay identical` | for all 6 files, `templates/.claude/commands/ukit/<f>` is byte-identical to `.claude/commands/ukit/<f>`; `tests/consistency/configDocsSync.test.js` passes | both trees |
| 5 | edge — **non-regression of the imperative** | `Claude Code path is not weakened` | every paragraph containing `subagent_type:` still contains `MANDATORY`; the total count of the literal `Do NOT` is unchanged from `git show HEAD:<file>`; no paragraph lost the `frontmatter model guarantees` clause | git HEAD vs working tree |
| 6 | edge — **unknown agent name** | `no delegation site names an agent that does not exist` | the set of agent names extracted from all 14 sites is a subset of the 6 filenames under `templates/.claude/agents/` (and, when it exists, `templates/.omp/agents/` — skipped with a message if absent, so this task stays independent of TASK-002) | repo files |
| 7 | edge — **parallelism preserved** | `batch steps stay per-task on both runtimes` | in `handoff-fullstack.md` I3 and R2–R4, `handoff-implement.md` and `handoff-review.md`, each paragraph containing `maxParallelAgents` still contains `once per` and now also names the omp `task` tool | same |

## Test Files

- `tests/consistency/ompCommandParity.test.js` **(new)** — cases 1, 2, 3, 5, 6, 7.
- `tests/consistency/configDocsSync.test.js` — case 4 (already implemented there; assert it passes,
  do not modify the file).

## Verification Commands

```bash
yarn test tests/consistency/ompCommandParity.test.js tests/consistency/configDocsSync.test.js
node tests/handoff/cycle7/test-selection-policy.test.mjs
git diff --stat templates/.claude/commands/ukit/ .claude/commands/ukit/
```

Test selection: targets are `templates/.claude/**` and `.claude/**`, which resolve by path convention
(`RULES.md` §Test selection step 2) — these are docs/manifest-adjacent files, so the consistency spec
above plus the handoff cycle spec that reads the command/agent docs are the covering set.

## Acceptance Criteria

- [ ] All 7 test cases PASS.
- [ ] All 14 delegation sites carry both the Claude Code and the omp form, naming the same agent.
- [ ] All 6 template files are byte-identical to their `.claude/commands/ukit/` mirrors.
- [ ] `handoff-clear.md` and `handoff-status.md` — and their mirrors — are **byte-unchanged**; they
      appear in no diff produced by this task.
- [ ] `git diff` shows **additive** changes only at delegation sites — no removed `MANDATORY`, no
      removed `Do NOT`, no reflowed paragraphs, no reordered steps.
- [ ] No file under `templates/.claude/agents/` or `templates/.omp/` was modified by this task.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes:
  - The six agent names as a fixed contract:
    `bug-debugger`, `code-reviewer`, `feature-implementer`, `handoff-planner`,
    `ukit-small-task-maintainer`, `ukit-vision-analyst`. TASK-002 ports these names unchanged to
    `templates/.omp/agents/`; this task only writes the strings, so there is no ordering dependency.
  - Role aliases `@lite` / `@code` / `@smart` defined by TASK-003 in `templates/.omp/config.yml`.
- Produces:
  - Command templates that are valid verbatim on both runtimes, asserted end-to-end by TASK-008.
    **No manifest item consumes them.** There is deliberately no `.omp/commands` link: omp's `claude`
    discovery provider (priority 80) already reads `.claude/commands` directly, so a link would be
    redundant — see PLAN.md §3 D10, which forbids `.omp/skills`, `.omp/commands` and `.omp/ukit`
    link items outright, and TASK-006 case 6 which asserts none exists. (An earlier draft of this
    line named a `multi-omp-commands-link` item; that item must not be created — plan review
    Round 2.)

---

## Discussion

### 2026-08-22 · planner · claude-opus-5

→ @executor: the user's hard constraint for this cycle is that `/ukit:*` must be "mượt mà nhất, chất
lượng đầu ra tốt nhất" on omp — same output quality, not merely "it runs". Two things carry that
quality, and both are cheap to lose.

The first is the **agent name**. It is the only thing that makes one sentence work on two runtimes:
Claude Code reads `subagent_type: "handoff-planner"`, omp reads `agent: "handoff-planner"`, and both
resolve to a file whose frontmatter pins the tier. Rename an agent on one side and the command text
becomes a lie on that runtime — silently, because the orchestrator will just do the work inline.

The second is the **imperative**. Those `MANDATORY` / `Do NOT … yourself in the current session`
sentences exist because an orchestrator that can do a step itself generally will, and then the step
runs on the wrong tier — a plan written by a code-tier model, or a review by the same model that
wrote the code. Case 5 diffs against `git show HEAD` precisely so that "tidying up" that phrasing
fails the task instead of passing review.

`handoff-clear.md` and `handoff-status.md` have zero delegation sites. **Leave them untouched — this
is now a hard rule, not a judgement call** (plan review Round 2: an earlier version of this paragraph
invited fixing "other Claude-Code-only phrasing" in them, which contradicts this task's own
byte-unchanged Acceptance Criterion and its `git diff --name-only` assertion).

Read them if you like, but the scope of this task is the 14 `subagent_type:` sites and nothing else.
If you find genuinely runtime-specific phrasing in either file, **report it in the Executor Report as
a follow-up candidate** rather than editing it: an unnecessary edit to a mirrored file is pure risk,
and the byte-unchanged assertion is what makes that risk zero rather than merely small.

---
