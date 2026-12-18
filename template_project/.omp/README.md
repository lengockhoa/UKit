# omp (Oh My Pi) adapter — {{project.name}}

UKit installs this workspace so that [omp](https://omp.sh) gets the same guardrails, agents and
context that Claude Code gets — without a second copy of the logic to keep in sync.

Stack: {{project.stack}} · package manager: `{{runtime.packageManager}}`

## What `ukit install` puts here

Eleven files, all managed by UKit. Re-running `ukit install` overwrites them and keeps a backup of
whatever was there before, so local edits are never silently lost — they move, they do not vanish.

| Path | What it is |
|------|------------|
| `.omp/AGENTS.md` | Thin context entry point. Imports the root `AGENTS.md` (`@../AGENTS.md`) rather than duplicating it. |
| `.omp/RULES.md` | Sticky hard rules that must survive compaction. |
| `.omp/config.yml` | Model roles, tool approval policy, dangerous-command patterns, memory and compact settings. |
| `.omp/README.md` | This file. |
| `.omp/hooks/pre/ukit-bridge.js` | Translates omp events into Claude Code hook payloads and runs the real `.claude/hooks/*` scripts. |
| `.omp/agents/bug-debugger.md` | Debugging lane. |
| `.omp/agents/code-reviewer.md` | Independent review lane. |
| `.omp/agents/feature-implementer.md` | Implementation lane. |
| `.omp/agents/handoff-planner.md` | Handoff planning lane. |
| `.omp/agents/ukit-small-task-maintainer.md` | Low-risk chores lane. |
| `.omp/agents/ukit-vision-analyst.md` | The only lane allowed to interpret images. |
| `.omp/agents/ukit-deep-reasoner.md` | Read-only Tier 3 verdict/direction lane. |

## Model roles

`.omp/config.yml` defines omp's native roles `smol` / `default` / `slow` / `vision` plus
back-compat aliases `lite` / `code` / `smart` that resolve to the same models. Agent frontmatter
references the native roles as `@smol` / `@default` / `@slow` / `@vision`, so retargeting a whole
tier is a one-line edit in one file — but remember the matching `lite`/`code`/`smart` alias is an
independent key: edit it too, or it keeps resolving to the old value.

| Role | Default model | Agents using it |
|------|---------------|-----------------|
| `smol` (alias `lite`) | `unic-lite` | `ukit-small-task-maintainer` |
| `default` (alias `code`) | `unic-code` | `feature-implementer`, `bug-debugger` |
| `slow` (alias `smart`) | `unic-smart` | `handoff-planner`, `code-reviewer`, `ukit-deep-reasoner` |
| `vision` | `unic-vision` | `ukit-vision-analyst` |

These are **literal model names on the UNIC gateway, not aliases**, and they ship as the installed
default. If this project does not run against UNIC, a maintainer swaps the three cost tiers
(`smol`/`default`/`slow` — and their `lite`/`code`/`smart` aliases) for the values in
`orchestration.modelTiers[*].claudeModel` in `.ukit/storage/config.json`.

`vision` is the exception and stays `unic-vision` either way: it is a *capability* lane, not a cost
tier. `unic-code` and `unic-smart` cannot read images on this gateway, so substituting one of them
would not downgrade image analysis — it would silently produce guesses.

## The six agents are shared with Claude Code

The agent names here are verbatim the same as the ones under `.claude/agents/`, so the same
instruction ("hand this to the code reviewer") routes to the same role on either runtime.

What differs is only the frontmatter contract: omp reads task agents from `.omp/agents/` and
deliberately skips `.claude/agents/*.md`, and its model field takes a `@role` reference instead of a
model id. The prompt bodies are ported, not rewritten.

## The hook bridge

`.omp/hooks/pre/ukit-bridge.js` does not reimplement any guardrail. It maps an omp event to the
matching Claude Code hook payload and executes the existing shell script under `.claude/hooks/`.
One source of truth, two runtimes — fix a hook once and both runtimes get the fix.

Two things worth knowing:

**Tool names are mapped explicitly, never guessed.** omp's write surface is `edit`, `write` *and*
`ast_edit`; all three map to the `Edit` group, or `ast_edit` would slip past `protect-files.mjs`.
`eval` maps to `Bash` so it still hits `block-dangerous.mjs`. Anything not in the
table maps to nothing and runs zero scripts — it never falls back to `Bash` or `Edit`.

**Failure direction is per-script, transcribed from each script's own header — not a blanket rule.**

- *Fail closed* (a crash or non-zero exit blocks the action): `protect-files.mjs`,
  `stale-spec-guard.mjs`, `handoff-model-guard.sh`, `context-hardcap-gate.mjs`,
  `block-dangerous.mjs`, `verification-guard.mjs`. These are gates; a broken gate must not open.
- *Fail open* (a crash logs a warning and the action proceeds): the advisory scripts —
  routing, backups, output compression, context reinjection, pressure reset, handoff resume.
  These improve a session; none of them should be able to halt one.

## Why there is no `.omp/skills/` or `.omp/commands/`

Their absence is deliberate, not an oversight — and if you "fix" it, a test will fail on purpose.

omp discovers capabilities from several providers in priority order, and its `claude` provider
already reads `.claude/skills/` and `.claude/commands/` directly. A copy or symlink under `.omp/`
would register at higher (native) priority, win deduplication, and give you a second location to
keep in sync for exactly zero new capability.

`.omp/agents/` is the one case that *must* be real files, because omp explicitly does not read
`.claude/agents/*.md`.

## Installing / removing

```bash
ukit install --tools=omp          # or --tools=oh-my-pi
ukit install                      # installs every adapter, omp included
ukit uninstall                    # removes the paths listed above
```
