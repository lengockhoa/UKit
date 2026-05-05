# Installation Guide

## Team Rule

**For this project, the only UKit command teammates should need to remember is `ukit install`.**

After it runs, the normal workflow is:
1. fill the docs baseline
2. open the AI tool
3. work in natural language

Do not turn normal onboarding into a list of UKit subcommands.
How the CLI binary itself gets installed or updated can stay a maintainer/platform concern; inside projects, the human-facing workflow still centers on `ukit install`.

---

## Initial Installation

### 1) Install the UKit CLI

```bash
npm install -g @ngockhoale/ukit
```

### 2) Install UKit into this project

Run from the project root:

```bash
ukit install
```

This creates or refreshes the UKit workspace (`.claude/`, adapters, metadata, and `docs/`).

It also provisions the shared runtime in `.ukit/storage/`, including:
- memory state
- prompt/output caches
- compact history
- threshold-based compact pressure tracking

If the repo still has a legacy visible `ukit/` runtime from older installs, rerunning `ukit install` now migrates that shared runtime into hidden `.ukit/` when it is safe to do so.

End users do not need to manage any of that manually.

### 3) Fill in the docs baseline

Complete these files before first serious use:
- `docs/PROJECT.md`
- `docs/MEMORY.md`
- `docs/STATUS.md`
- `docs/TASKS.md`
- `docs/WORKLOG.md`

### 4) Open your AI tool

After install, give natural-language requests such as:
- review this change
- fix this bug
- implement this feature
- follow the existing pattern

No slash command is required.
Teammates also should not need to know skill names — Claude Code / Codex should auto-detect and use the right project-local skill from the prompt plus the files/tools involved.
The workspace should also lean on indexed source code to find files/tests fast and prefer targeted verification before broad blanket checks.
When long sessions grow large, the shared runtime should compact old safe-zone context automatically near its configured threshold without changing the human workflow.
By default, the soft threshold comes from the configured compact token threshold and the hard threshold is about 20% above that; UKit should compact logs/history first while preserving the active task, rules, decisions, and current code focus.

---

## Updating

To refresh the workspace after UKit changes, rerun the same command:

```bash
ukit install
```

UKit is designed so first install and later refreshes use the same command.

---

## Troubleshooting

### `ukit` command not found

```bash
npm install -g @ngockhoale/ukit
```

### Workspace files seem stale

```bash
ukit install
```

### The AI lacks project context

Check that the docs baseline files exist and are filled in:
- `docs/PROJECT.md`
- `docs/MEMORY.md`
- `docs/STATUS.md`
- `docs/TASKS.md`
- `docs/WORKLOG.md`

---

## Maintainer / Debug Note

UKit may expose additional subcommands for maintainers and debugging. Upstream skill catalogs, GitHub skill repos, and awesome lists are also maintainer inputs — not the default team workflow.

If maintainers pull ideas from official skill ecosystems or curated lists, they should package those improvements into UKit and have teammates rerun the same install command.

Those sources should not become a new onboarding burden.

When in doubt, keep the guidance simple:

> rerun `ukit install`, then work in natural language inside the AI tool.
