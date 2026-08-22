# TASK-002 — Agent differential analysis + port all 6 agents to `.omp/agents/`

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (Component A), §3 D6, D15

## Goal

Produce a written per-agent differential analysis of UKit's six Claude Code agents, then port all six
to omp task agents under `templates/.omp/agents/` with a justified frontmatter mapping — preserving
each agent's tier, tool grant, read-only/write posture, blocking/sidecar posture, dual daily-vs-handoff
mode and output contract.

## Target Files

- `docs/research/2026-08-22_omp-agent-parity.md` **(new)** — the differential analysis. One row per
  agent covering: Claude Code `model` + UKit tier, `tools` grant, read-only vs write, blocking vs
  non-blocking sidecar, daily/handoff dual mode (yes/no), output contract (what the caller parses),
  and the resulting omp frontmatter with a one-line justification per non-obvious field.
  Adding a **new** file here is in scope; existing `docs/research/**` files are frozen (§2).
- `templates/.omp/agents/bug-debugger.md` **(new)**
- `templates/.omp/agents/code-reviewer.md` **(new)**
- `templates/.omp/agents/feature-implementer.md` **(new)**
- `templates/.omp/agents/handoff-planner.md` **(new)**
- `templates/.omp/agents/ukit-small-task-maintainer.md` **(new)**
- `templates/.omp/agents/ukit-vision-analyst.md` **(new)**

### Source of truth (read these first)

`templates/.claude/agents/{bug-debugger,code-reviewer,feature-implementer,handoff-planner,ukit-small-task-maintainer,ukit-vision-analyst}.md`.
The body (system prompt) is ported **verbatim** except where a sentence names a Claude-Code-only
mechanism; only the frontmatter is translated. Verified current frontmatter:

| file | `model` | UKit tier | `tools` |
|---|---|---|---|
| bug-debugger.md | `sonnet` | code | Read, Grep, Glob, Bash, Edit, TodoWrite |
| code-reviewer.md | `opus` | smart | Read, Grep, Glob, Bash — **read-only by design** |
| feature-implementer.md | `sonnet` | code | Read, Edit, Write, Grep, Glob, Bash, TodoWrite |
| handoff-planner.md | `opus` | smart | Read, Edit, Write, Glob, Bash, TodoWrite |
| ukit-small-task-maintainer.md | `haiku` | lite | Read, Grep, Glob, Edit, Write — **non-blocking sidecar** |
| ukit-vision-analyst.md | `unic-vision` | vision lane | Read, Glob, Bash — **read-only by design** |

### Required omp frontmatter contract

Required keys: `name`, `description`. Optional keys to be set with justification: `tools`,
`model` (as a `@role` alias), `blocking`, `output`, `spawns`, `thinking-level`, `autoloadSkills`,
`advisor`.

- `name` and `description` are **required** by omp and `name` must match the Claude Code file's
  `name` byte-for-byte (cross-runtime contract, §7).
- `model` uses the aliases from `.omp/config.yml`: `"@code"`, `"@smart"`, `"@lite"`, `"@vision"`.
  `ukit-vision-analyst` maps to `@vision` → `unic-vision`; it must **not** be mapped to `@code`/`@smart`.
- Claude Code tool names map to omp tool names: `Read`→`read`, `Grep`→`grep`, `Glob`→`glob`,
  `Bash`→`bash`, `Edit`→`edit` **and** `ast_edit`, `Write`→`write`, `TodoWrite`→omp's todo tool if
  present, otherwise omitted (record the choice in the analysis).
  **Read-only agents (`code-reviewer`, `ukit-vision-analyst`) must be granted neither `edit`, `write`
  nor `ast_edit`** — omitting `ast_edit` from a write grant is a bug; including it in a read-only
  grant is a worse bug.
- `ukit-small-task-maintainer` must carry `blocking: false` (it is an explicitly non-blocking
  sidecar lane per `CLAUDE.md`); no other agent sets `blocking: false`.
- `code-reviewer` must keep its `REVIEW_TARGET_TYPE` contract (`code` | `spec` | `plan` | `diff`) and
  its four verdict strings intact in the body.
- `bug-debugger` and `feature-implementer` must keep both modes (daily/ad-hoc DEFAULT vs
  `docs/AI_HANDOFF/` handoff mode) intact in the body.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `all six omp agents exist with required frontmatter` | `templates/.omp/agents/` contains exactly the 6 files; each parses to frontmatter with a non-empty `name` and `description`; the six `name` values deep-equal the six names read from `templates/.claude/agents/*.md` | repo files |
| 2 | unit (happy) | `tier mapping matches the Claude Code model` | `model` is `"@code"` for bug-debugger + feature-implementer, `"@smart"` for code-reviewer + handoff-planner, `"@lite"` for ukit-small-task-maintainer, `"@vision"` for ukit-vision-analyst | repo files |
| 3 | unit (happy) | `differential analysis covers every agent and every axis` | `docs/research/2026-08-22_omp-agent-parity.md` mentions all 6 agent names, and each of the literal axis labels `tier`, `tools`, `read-only`, `blocking`, `dual mode`, `output contract` | repo files |
| 4 | edge — **aliasing / omitted-tool** | `write grants include ast_edit` | for bug-debugger, feature-implementer, handoff-planner, ukit-small-task-maintainer: `tools` contains `edit` AND `ast_edit`. A grant containing `edit` but not `ast_edit` fails the test | repo files |
| 5 | edge — **privilege escalation** | `read-only agents get no write tool at all` | for code-reviewer and ukit-vision-analyst: `tools` intersected with `['edit','write','ast_edit','apply_patch']` is empty | repo files |
| 6 | edge — **capability-lane pinning** | `ukit-vision-analyst is never repointed at a cost tier` | `ukit-vision-analyst.md` frontmatter `model` is exactly `"@vision"`; its body does not contain the substrings `@code` or `@smart`; the file carries the Claude Code warning **verbatim** — the literal string `real gateway model name, NOT an alias` and the literal string `do NOT "fix" this to sonnet/opus` (both copied character-for-character from `templates/.claude/agents/ukit-vision-analyst.md:4`) | repo files |
| 7 | edge — **sidecar posture** | `only the small-task maintainer is non-blocking` | `ukit-small-task-maintainer.md` has `blocking: false`; the other 5 files do not contain the string `blocking: false` | repo files |
| 8 | edge — **body fidelity** | `dual-mode and verdict contracts survive the port` | bug-debugger and feature-implementer bodies each contain both `Daily/ad-hoc` and `docs/AI_HANDOFF/`; code-reviewer body contains all four of `APPROVED`, `APPROVED-WITH-MINOR`, `CHANGES-REQUESTED`, `CRITICAL` and the token `REVIEW_TARGET_TYPE` | repo files |
| 9 | edge — **vendor-name substitution (UNIC naming must survive)** | `no ported agent hardcodes a vendor model where a role alias belongs` | for all six `templates/.omp/agents/*.md`: the frontmatter `model` value matches `/^@(lite\|code\|smart\|vision)$/` — a bare `sonnet`, `opus`, `haiku`, `claude-sonnet-5`, `claude-opus-5` or `claude-haiku-4-5` FAILS. Resolving each `model` through `modelRoles` in `templates/.omp/config.yml` yields a `unic-*` name for all six; `ukit-vision-analyst` resolves to exactly `unic-vision`. The test **skips with an explicit message** if `templates/.omp/config.yml` does not yet exist, so it never couples this task's wave to TASK-003. | repo files |

## Test Files

- `tests/consistency/ompAgentParity.test.js` **(new)** — all 9 cases. Follow the style of
  `tests/consistency/configDocsSync.test.js`: vitest `describe`/`it`, `node:fs`, a `root` computed
  from `fileURLToPath(import.meta.url)`, and a small local frontmatter parser (do **not** add a
  YAML-frontmatter dependency; the repo's only runtime dep is `yaml@^2.8.2`, which is already
  available if you need it).

## Verification Commands

```bash
yarn test tests/consistency/ompAgentParity.test.js tests/consistency/configDocsSync.test.js
```

Test selection: targets are `templates/.omp/**` and a new `docs/research/` file, which
`.cache/index/tests-map.json` does not cover (step 1 empty) and which no path convention in
`RULES.md` §Test selection maps (step 2 empty for `.omp`). The task therefore creates its own
dedicated spec above and pairs it with the neighbouring consistency spec, which keeps the selection
non-empty without falling back to `yarn test:release-core`.

## Acceptance Criteria

- [ ] All 9 test cases PASS.
- [ ] Every ported agent references its tier through an `@role` alias that resolves to a `unic-*`
      name; no vendor model name (`sonnet`/`opus`/`haiku`/`claude-*`) appears as a frontmatter `model`
      value in any of the six files. *(PLAN.md §3 D15)*
- [ ] `.omp/agents/ukit-vision-analyst.md` carries the Claude Code warning **verbatim** —
      `real gateway model name, NOT an alias` and `do NOT "fix" this to sonnet/opus`.
- [ ] `docs/research/2026-08-22_omp-agent-parity.md` exists and contains a per-agent table plus a
      one-line justification for every non-obvious omp frontmatter field.
- [ ] All six `templates/.omp/agents/*.md` exist; the six `name` values are byte-identical to the
      Claude Code originals.
- [ ] No existing file under `docs/research/`, `docs/plans/`, `docs/RELEASE_*.md` or
      `docs/AI_HANDOFF/archive/` was modified.
- [ ] No existing file under `templates/.claude/agents/` was modified by this task.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes:
  - The six Claude Code agent files under `templates/.claude/agents/` (read-only).
  - Role aliases `@lite`, `@code`, `@smart`, `@vision` — **defined** by TASK-003 in
    `templates/.omp/config.yml`. This task only writes the alias strings into frontmatter; it does
    not read that file, so there is no ordering dependency. The four literal strings are the contract.
- Produces:
  - `templates/.omp/agents/<name>.md` for the six names
    `bug-debugger`, `code-reviewer`, `feature-implementer`, `handoff-planner`,
    `ukit-small-task-maintainer`, `ukit-vision-analyst` — TASK-006 adds one manifest item per file
    (`multi-omp-agent-<name>`), and TASK-005's command text delegates to these exact names.
  - `docs/research/2026-08-22_omp-agent-parity.md` — referenced by TASK-009's docs update.

---

## Discussion

### 2026-08-22 · planner · claude-opus-5

→ @executor: the two traps here are both about the **tool grant**, and they point in opposite
directions. Trap one: omp's write surface is `edit`, `write` *and* `ast_edit`; a write-capable agent
that is granted only `edit`/`write` can still be routed around, and worse, `ast_edit` calls would
skip the hook gates. Trap two: `code-reviewer` and `ukit-vision-analyst` are read-only **by design** —
`code-reviewer` because an independent gate that can edit the code it reviews is not a gate, and
`ukit-vision-analyst` because it is the lane that *clears* the vision gate and must never be the lane
that trips it. Do not add `ast_edit` to those two while "being consistent".

`TodoWrite` has no verified omp equivalent. Do not invent one — check omp's tool list, and if there
is no todo tool, omit it and say so in the analysis. A frontmatter key naming a tool omp does not
have is worse than an absent key.

Whether omp's `spawns`, `thinking-level`, `advisor` and `autoloadSkills` are worth setting is a
genuine judgement call per agent (e.g. `advisor` reads like a fit for `code-reviewer`'s sidecar diff
mode, `thinking-level` for `handoff-planner`). Set them where you can justify the choice in one line;
leave them unset where you cannot. An unset optional key is honest; a guessed one is not.

### 2026-08-22 · planner · claude-opus-5 (UNIC-naming amendment)

→ @executor: one hard rule was added — **never write a vendor model name where a `@role` alias
belongs** (PLAN.md §3 D15), and case 9 enforces it across all six files.

The reason this needs a test rather than a note: omp's frontmatter accepts a literal model name
perfectly happily, and `model: claude-sonnet-5` in a ported agent would look completely normal in
review. But it hardcodes a routing decision that `modelRoles` is supposed to own, so the moment a
maintainer switches provider, five agents follow `config.yml` and one silently does not. The tier
contract would still *look* intact in `config.json`.

`ukit-vision-analyst` is the one where this goes from a config smell to a correctness bug. Its
Claude Code frontmatter already carries the warning, and I want it copied **verbatim**, not
paraphrased:

```
model: unic-vision  # real gateway model name, NOT an alias. unic-code/unic-smart cannot read images on this gateway — do NOT "fix" this to sonnet/opus.
```

On the omp side `model` becomes `"@vision"` and `modelRoles.vision` carries `unic-vision`, so adapt
the *key*, but keep both warning sentences character-for-character — case 6 asserts the literal
strings. The sentence is doing real work: it is the only thing in the file explaining why a model
name that looks like a typo is correct.

Case 9 skips cleanly if `templates/.omp/config.yml` (TASK-003) is not present yet, exactly like case
6's existing pattern. Both tasks are wave 1 and must stay independent — do not add a dependency on
TASK-003 to make the resolution assertion easier.

---

## Executor Report
EXECUTOR_TOOL: Claude Code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: |
  Initial run of `yarn test tests/consistency/ompAgentParity.test.js` before any implementation:

  Test Files  1 failed (1)
       Tests  30 failed | 1 skipped (31)

  Representative failures (all 6 agent-file cases failed the same way — file not created yet):

    FAIL  tests/consistency/ompAgentParity.test.js > all six omp agents exist with required frontmatter > templates/.omp/agents/ contains exactly the 6 expected files
    AssertionError: expected [] to deeply equal [ 'bug-debugger.md', …, 'ukit-vision-analyst.md' ]

    FAIL  tests/consistency/ompAgentParity.test.js > each ported agent parses to frontmatter with a non-empty name and description
    Error: no frontmatter block found in .../templates/.omp/agents/bug-debugger.md
    (ENOENT under the hood — readFrontmatter threw because the file did not exist)

    FAIL  tests/consistency/ompAgentParity.test.js > tier mapping matches the Claude Code model > bug-debugger maps to model @code
    Error: ENOENT: no such file or directory, open '.../templates/.omp/agents/bug-debugger.md'

    FAIL  tests/consistency/ompAgentParity.test.js > differential analysis covers every agent and every axis > the analysis file exists
    AssertionError: expected false to be true // Object.is equality
    (docs/research/2026-08-22_omp-agent-parity.md did not exist yet)

    FAIL  tests/consistency/ompAgentParity.test.js > edge: aliasing / omitted-tool — write grants include ast_edit > bug-debugger tools contain both edit and ast_edit
    Error: ENOENT: no such file or directory, open '.../templates/.omp/agents/bug-debugger.md'

    FAIL  tests/consistency/ompAgentParity.test.js > edge: capability-lane pinning — ukit-vision-analyst is never repointed at a cost tier > frontmatter model is exactly "@vision"
    Error: ENOENT: no such file or directory, open '.../templates/.omp/agents/ukit-vision-analyst.md'

    FAIL  tests/consistency/ompAgentParity.test.js > edge: sidecar posture — only the small-task maintainer is non-blocking > ukit-small-task-maintainer.md has blocking: false
    Error: ENOENT: no such file or directory, open '.../templates/.omp/agents/ukit-small-task-maintainer.md'

    FAIL  tests/consistency/ompAgentParity.test.js > edge: body fidelity — dual-mode and verdict contracts survive the port > bug-debugger body contains both "Daily/ad-hoc" and "docs/AI_HANDOFF/"
    Error: ENOENT: no such file or directory, open '.../templates/.omp/agents/bug-debugger.md'

    FAIL  tests/consistency/ompAgentParity.test.js > edge: vendor-name substitution … > every frontmatter model is a bare @role alias, never a vendor model name
    Error: ENOENT: no such file or directory, open '.../templates/.omp/agents/bug-debugger.md'

  1 test skipped as designed: "resolving each model through modelRoles … (skipped: templates/.omp/config.yml
  does not exist yet — TASK-003 not run in this worktree)" — confirms case 9's skip path fires cleanly
  without any TASK-003 dependency.

  All failures were for the expected reason (target files/dir not yet created); no test was
  accidentally green before implementation.
Verification Output: |
  $ yarn test tests/consistency/ompAgentParity.test.js tests/consistency/configDocsSync.test.js

   RUN  v2.1.9 /Users/lenk/DATA/WORKING/AI PROJECT/UKit/.worktrees/task-002

   ✓ tests/consistency/configDocsSync.test.js (10 tests) 7ms
   ✓ tests/consistency/ompAgentParity.test.js (31 tests | 1 skipped) 21ms

   Test Files  2 passed (2)
        Tests  40 passed | 1 skipped (41)
     Start at  06:59:26
     Duration  235ms

  Done in 0.65s.

  Note on the 1 skip: it is case 9's `templates/.omp/config.yml` (TASK-003) resolution sub-case,
  by design (Discussion, "case 9 skips cleanly if templates/.omp/config.yml (TASK-003) is not
  present yet"). The unconditional half of case 9 (bare `@role` regex + "no vendor name" check)
  ran and passed for all six files.

  Note on environment: `configDocsSync.test.js` requires `.ukit/storage/config.json`, which is
  gitignored local runtime state, not a repo source file. It was absent from this worktree
  (also absent in sibling worktrees task-001/task-004; present in task-003/task-005, apparently
  from prior local setup). Copied byte-identical from the repo root's `.ukit/storage/config.json`
  into this worktree's `.ukit/storage/config.json` so the paired verification command could run —
  this is untracked local runtime state (`.ukit/` is gitignored), not a source-file change, and
  `git status --porcelain` in this worktree confirms zero tracked-file diffs from this copy.
Status: PASS
Note: none
