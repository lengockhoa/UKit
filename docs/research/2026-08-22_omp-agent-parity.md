# omp agent parity — differential analysis (2026-08-22)

Source: the six Claude Code agents under `templates/.claude/agents/`. This doc records, per
agent, every axis that had to survive the port to `templates/.omp/agents/`, plus a one-line
justification for every non-obvious omp frontmatter field. Reviewed against `docs/AI_HANDOFF/PLAN.md`
§3 D2 (tool-name mapping), D6 (model tiers as `modelRoles`), D15 (UNIC names survive the port).

## Axes checked (one row per agent)

| Agent | tier | tools (Claude Code) | tools (omp) | read-only | blocking | dual mode | output contract |
|---|---|---|---|---|---|---|---|
| `bug-debugger` | code | Read, Grep, Glob, Bash, Edit, TodoWrite | read, grep, glob, bash, edit, ast_edit | no | default (blocking) | **yes** — Daily/ad-hoc (default) vs Handoff mode | `STATUS/EXECUTOR_TOOL/EXECUTOR_MODEL/.../NEXT` report block, appended as `## Executor Report` in handoff mode |
| `code-reviewer` | smart | Read, Grep, Glob, Bash | read, grep, glob, bash | **yes — by design** | default (blocking in code/spec/plan mode; explicitly non-blocking *sidecar* only in `REVIEW_TARGET_TYPE=diff`) | no (has 3 `REVIEW_TARGET_TYPE` variants instead — code / spec / plan / diff, not a daily-vs-handoff split) | `VERDICT: APPROVED\|APPROVED-WITH-MINOR\|CHANGES-REQUESTED\|CRITICAL` (code), `Status: Approved\|Issues Found` (spec/plan), `STATUS: clean\|issues-found` (diff sidecar) |
| `feature-implementer` | code | Read, Edit, Write, Grep, Glob, Bash, TodoWrite | read, edit, write, ast_edit, grep, glob, bash | no | default (blocking) | **yes** — Daily/ad-hoc (default) vs Handoff mode | same shape as `bug-debugger`'s report block |
| `handoff-planner` | smart | Read, Edit, Write, Glob, Bash, TodoWrite (**no Grep**) | read, edit, write, ast_edit, glob, bash (no grep) | no | default (blocking) | no | `## Planner Report` footer on `PLAN.md` + a `## Planner Self-Audit` checklist; returned message capped at 25 lines |
| `ukit-small-task-maintainer` | lite | Read, Grep, Glob, Edit, Write | read, grep, glob, edit, write, ast_edit | no | **`blocking: false`** — explicit non-blocking sidecar lane | no | `STATUS: DONE\|SKIPPED\|HAND_BACK` block |
| `ukit-vision-analyst` | vision (capability lane, not a cost tier) | Read, Glob, Bash | read, glob, bash | **yes — by design** | default (blocking) | no | `STATUS: OK\|NO_IMAGE\|UNREADABLE\|WRONG_MODEL` block + a JSON receipt file for the vision gate |
| `ukit-deep-reasoner` | smart | Read, Grep, Glob, Bash | read, grep, glob, bash | **yes — by design** (3.10.0: direction only; the Tier 2 caller implements) | non-blocking advisor | no | compact direction: root cause / decision + rationale, files+symbols, risks, verification |

Both `bug-debugger` and `feature-implementer` carry the dual daily/handoff mode; the other four do
not — `code-reviewer` instead branches on `REVIEW_TARGET_TYPE` (a different axis, not a
daily-vs-handoff split), and `handoff-planner`/`ukit-small-task-maintainer`/`ukit-vision-analyst`
have exactly one operating mode.

## omp frontmatter — per-agent, with justification for every non-obvious field

`name` and `description` are copied unchanged from the Claude Code frontmatter (`name` is the
cross-runtime contract; `description` needed no Claude-Code-only phrasing, so no translation was
required). Every agent's system-prompt body is ported **byte-identical** to its Claude Code source
— verified programmatically, not by inspection — because none of the six bodies name a
Claude-Code-only mechanism (no `Agent tool` / `subagent_type:` text anywhere in the six files); the
`.claude/skills/`, `.claude/ukit/index/*.mjs` paths they do reference stay valid on omp per PLAN.md
§3 D10 (the claude provider reads `.claude/skills/*/SKILL.md`, and the `.mjs` scripts are invoked by
plain path on both runtimes), so nothing there needed rewriting either.

### `bug-debugger.md`
- `model: "@code"` — Claude Code `model: sonnet` already carried the `# unic-code` comment; `@code`
  is the omp alias for the same tier (D6).
- `tools: ["read","grep","glob","bash","edit","ast_edit"]` — `edit` maps 1:1 from Claude Code's
  `Edit`; `ast_edit` is **added**, not renamed, because omp's write surface is `edit`+`write`+`ast_edit`
  and an agent left write-capable without `ast_edit` could still edit through a path the vision/
  protect-files gates don't cover (PLAN.md §3 D2, "trap 1"). `TodoWrite` is **omitted**: omp's tool
  list (as documented in this repo — see `PLAN.md` §3 D2's mapping table) has no todo-list tool, and
  a frontmatter key naming a tool omp doesn't have is worse than an absent one (task Discussion).
- No `blocking` key: this agent is a normal blocking task agent, not the sidecar lane — only
  `ukit-small-task-maintainer` sets `blocking: false`.

### `code-reviewer.md`
- `model: "@smart"` — Claude Code `model: opus` / `# unic-smart` → `@smart` (D6).
- `tools: ["read","grep","glob","bash"]` — **no** `edit`/`write`/`ast_edit`. This is deliberate and
  load-bearing, not an oversight: an independent review gate that can edit the code it reviews is
  not a gate (task Discussion, "trap 2"). Verified: the intersection of this list with
  `['edit','write','ast_edit','apply_patch']` is empty.
- `advisor` left **unset**: it reads like a plausible fit for the `REVIEW_TARGET_TYPE=diff` sidecar
  mode, but no omp schema is vendored in this repo to confirm the field's actual semantics (PLAN.md's
  "Known gaps" — omp is not installed here). Guessing its shape would be exactly the "confident
  invention" failure `handoff-planner`'s own Grounding section warns against. Left as a documented
  gap rather than a guessed value.

### `feature-implementer.md`
- `model: "@code"` — same reasoning as `bug-debugger`.
- `tools: ["read","edit","write","ast_edit","grep","glob","bash"]` — `Edit`→`edit`+`ast_edit` (same
  "trap 1" reasoning as `bug-debugger`), `Write`→`write`. `TodoWrite` omitted (no omp equivalent).

### `handoff-planner.md`
- `model: "@smart"` — Claude Code `model: opus` / `# unic-smart` → `@smart` (D6); the file's own body
  already says "Always use the strongest available model".
- `tools: ["read","edit","write","ast_edit","glob","bash"]` — **note the absence of `grep`**: the
  Claude Code source's `tools` list is `["Read","Edit","Write","Glob","Bash","TodoWrite"]` — it does
  not grant `Grep` either, and the port preserves that exactly rather than "fixing" it to look
  consistent with the other write-capable agents. `TodoWrite` omitted (no omp equivalent).
- `thinking-level` left **unset**: the Discussion flags this as a plausible fit for a planning agent,
  but — same reasoning as `code-reviewer`'s `advisor` — no omp schema is vendored here to confirm
  what values/semantics the field takes, so setting one would be a guess presented as a decision.

### `ukit-small-task-maintainer.md`
- `model: "@lite"` — Claude Code `model: haiku` / `# unic-lite` → `@lite` (D6).
- `tools: ["read","grep","glob","edit","write","ast_edit"]` — `Edit`→`edit`+`ast_edit`, `Write`→`write`,
  same "trap 1" reasoning.
- `blocking: false` — this is the **only** agent that sets it. The Claude Code body is explicit that
  this lane "must never block, replace, or slow the user's main task" and runs as a
  "sidecar/parallel lane"; `blocking: false` is the one omp field with a direct, unambiguous mapping
  to that existing constraint, so it is set (unlike the unset judgement calls above, this one needed
  no guessing — the source body already states the exact behavior the field controls).

### `ukit-vision-analyst.md`
- `model: "@vision"` with the comment
  `# real gateway model name, NOT an alias. unic-code/unic-smart cannot read images on this gateway — do NOT "fix" this to sonnet/opus.`
  copied **character-for-character** from `templates/.claude/agents/ukit-vision-analyst.md:4`. The
  *value* changes shape (Claude Code writes the literal gateway name `unic-vision` directly, because
  Claude Code's `model:` frontmatter key takes a raw model id; omp's takes a `@role` alias) — so the
  key is adapted from a literal name to `"@vision"`, resolving through `modelRoles.vision` to
  `unic-vision` (D6) — but the warning is not paraphrased, because it is the only thing in the file
  explaining why a value that looks like a typo is correct, and `@vision` is exactly as easy to
  "fix" to `@smart` by a well-meaning future edit as the original was to "fix" to `opus`.
- `tools: ["read","glob","bash"]` — **no** `edit`/`write`/`ast_edit`, same reasoning as
  `code-reviewer`: this is the lane that *clears* the vision gate, so it must never be the lane that
  trips it (task Discussion, "trap 2"). Verified: intersection with the write-tool set is empty.
- `@vision` is a **capability lane, not a cost tier** (PLAN.md §3 D6): it never appears as an `@code`/
  `@smart` substitution anywhere in this file, frontmatter or body — verified by grep, not assumed.

## Fields left unset across all six agents, and why

`output`, `spawns`, `thinking-level` (except the reasoning noted for `handoff-planner` above),
`autoloadSkills`, and `advisor` (except the reasoning noted for `code-reviewer` above) are left
**unset** on every agent. omp is not installed in this repo and no omp source or schema is vendored
here (same "Known gaps" constraint `PLAN.md` already documents for the omp env-var probe and the
post-compact `session_start` assumption). Setting any of these to an invented value would look like
a considered decision in review while actually being unverified — exactly the "constant wearing a
decision's clothes" failure `PLAN.md` §3 D15 calls out for `providers.unic`. An unset optional key
is honest; a guessed one is not (task Discussion). A maintainer with omp installed can fill these in
once the real schema is confirmed — this is recorded as a gap here, not silently dropped.

## Tool-name mapping applied (source of truth: `PLAN.md` §3 D2)

| Claude Code tool | omp tool(s) | note |
|---|---|---|
| `Read` | `read` | |
| `Grep` | `grep` | |
| `Glob` | `glob` | |
| `Bash` | `bash` | |
| `Edit` | `edit`, `ast_edit` | both added for every write-capable agent — omitting `ast_edit` from a write grant would let that agent bypass the vision-gate/protect-files hooks that only fire on `Edit`/`Write` (D2 "trap 1") |
| `Write` | `write` | |
| `TodoWrite` | *(omitted)* | omp's documented tool set (D2's mapping table) has no todo-list tool; naming one that doesn't exist is worse than omitting the key |
