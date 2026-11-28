# Installation Guide

## Highest-Priority Team Rule

**For normal contributors, the only UKit command to remember is:**

```bash
ukit install
```

Everything else is maintainer/debug territory.

After install, the normal workflow is:
1. fill the docs baseline
2. open Claude Code, Codex, or omp
3. describe the task in natural language

Do **not** train the team to remember slash commands, skill names, router names, subagent names, or extra UKit CLI commands.
How the CLI binary itself gets installed or updated can stay a maintainer/platform concern; inside projects, the human-facing workflow still centers on `ukit install`.

---

## What `ukit install` does

`ukit install` is the product surface.

It refreshes the workspace so the AI can:
- use the **source-code index first** to find the right files quickly
- auto-detect the right **project-local skill** from prompt + tool/file evidence
- keep hidden lanes hidden (for example Docker packaging or DuraOne)
- prefer **targeted verification** before blanket full-suite runs
- reuse the same routed memory across Claude/Codex/omp adapters

In short: **one install command, then natural-language work**.

---

## Quick Start

### 1) Install the UKit CLI

```bash
npm install -g @ngockhoale/ukit
```

### 2) Install or refresh the project workspace

Run from the project root:

```bash
ukit install
```

This creates or refreshes the UKit workspace, including project AI config, hooks, hidden skills, adapters, metadata, and docs scaffolding.
It also provisions the shared runtime in `.ukit/storage/`, including memory state, prompt/output caches, compact history, and compact-pressure state.
If the repo still has a legacy visible `ukit/` runtime from older installs, rerunning `ukit install` now migrates that shared runtime into hidden `.ukit/` when it is safe to do so.

### 3) Fill the docs baseline

Before serious implementation/debugging, make sure these exist and are useful:
- `docs/PROJECT.md`
- `docs/MEMORY.md`
- `docs/AI_HANDOFF/`
- `docs/WORKLOG.md`

### 4) Open your AI tool and work naturally

Example requests:
- `review this auth change for regressions`
- `fix the failing order export bug`
- `implement product search like the existing customer search flow`
- `containerize this app with Docker and docker compose`
- `làm theo kiểu duraone cho màn agreement này`

No slash command is required.
No one on the team should need to know which skill or hidden lane gets activated.

---

## What should happen automatically after install

### 1) Index-first code lookup

UKit should treat the **source-code index as priority #1** for real code tasks.

That means the AI should:
- find target files quickly
- find related abstractions quickly
- find nearby tests quickly
- keep context small instead of opening the whole repo

If the workspace is healthy, the AI should be able to localize work faster than manual broad repo reading.

### 2) Hidden skill activation

End users should **not** need to know skill names.

UKit should auto-load the smallest useful skill set from:
- the user prompt
- the file being read/edited
- tool evidence such as Bash / Read / Grep / Glob activity

Examples:
- Docker / Compose / containerize prompts → hidden Docker packaging lane
- DuraOne file paths or “làm theo kiểu duraone” → hidden DuraOne lane
- docs edits → docs-quality lane
- auth / security / tokens → security lane

### 3) Verification that matches the scope

UKit should prefer:
1. related tests first
2. then lint/typecheck if needed
3. then broader verification only when justified

This keeps speed high **without wasting tokens or compute**.

### 4) Safe auto-compact near the runtime threshold

When long sessions grow large, the shared runtime should compact old **safe-zone** context automatically near its configured threshold.

Default behavior:
- soft threshold = `compact.bestTokens` (shipped default 100000)
- hard threshold = round(soft × 1.6), capped at `compact.stopTokens` (shipped default 250000), i.e. 160000 with shipped defaults (`src/core/compact/threshold.js`)
- old summaries/log noise get compacted first
- active task, rules, decisions, and current code focus are preserved first

The goal is to save tokens without making output quality worse than the uncompacted baseline.

---

## When to rerun `ukit install`

Rerun the same command whenever:
- UKit templates changed
- hooks/settings seem stale
- a teammate says the workspace drifted
- hidden skills/routing feel outdated
- the project shape changed a lot and you want a fresh baseline

```bash
ukit install
```

Same command for first install and refresh.

---

## Troubleshooting

### `ukit` command not found

```bash
npm install -g @ngockhoale/ukit
```

### Workspace looks stale

```bash
ukit install
```

### Windows: every Edit/Write/Bash is denied by a UKit hook

Hook `.sh` scripts need a bash. UKit launches them through Git for Windows, never WSL.

1. Install Git for Windows (it ships `bash.exe`).
2. If bash lives somewhere unusual, set an absolute path: `UKIT_BASH_BIN=C:/Program Files/Git/bin/bash.exe`
   (`CLAUDE_CODE_GIT_BASH_PATH` is honoured as the next fallback).
3. Run `ukit doctor`; it flags Windows hook launch failures.
4. A `.sh` hook whose bash cannot be found or started is reported as `spawn-unavailable` and warned
   instead of denying the tool call. If you still see denials, the hook itself blocked or timed out.
5. Keep hook scripts LF: `.claude/.gitattributes` pins `*.sh` to `eol=lf`; if a CRLF checkout already
   happened, run `git add --renormalize .` and re-checkout the `.sh` files.

### AI is not finding the right files fast enough

Check these first:
- `docs/PROJECT.md`
- `docs/MEMORY.md`
- `docs/AI_HANDOFF/`
- `docs/WORKLOG.md`
- the workspace was refreshed recently with `ukit install`
- the repo still contains the source files you expect the AI to index

### A hidden skill did not seem to trigger

Do **not** teach the team skill names first.

Instead:
1. rerun `ukit install`
2. make the prompt more concrete
3. mention the real file / feature / stack in the prompt

Examples:
- better than `fix this`
- use `fix auth token validation in src/auth/tokenStore.js`

---

## Maintainer Notes

UKit may expose additional subcommands and internal helpers for maintainers.
That is fine.

But the **human-facing team workflow must stay centered on one command**:

```bash
ukit install
```

If maintainers improve routing, skills, Docker support, DuraOne support, delegation, or verification behavior, the preferred rollout is:
1. ship it into UKit
2. ask teammates to rerun `ukit install`

Not:
- “everyone memorize 5 more commands”
- “everyone learn router internals”
- “everyone manually pick a skill”

---

## Bottom line

If you are unsure what to tell the team, tell them this:

> Run `ukit install`, then open Claude/Codex/omp and ask naturally. UKit should handle index-first file lookup, hidden skill routing, and scoped verification automatically.
