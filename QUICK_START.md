# UKit Quick Start

## One Rule First

**Teach the team exactly one UKit command: `ukit install`.**

That is the highest-priority workflow. After install, people should open their AI tool and talk in natural language. They should not need to memorize `doctor`, `diff`, `index`, or `uninstall` just to do normal work.

---

## 1. Prerequisites

Make sure you have:
- Node.js 20+
- Git
- a supported AI tool (Claude Code, Codex, or omp)

Quick checks:

```bash
node --version
git --version
```

---

## 2. Install the UKit CLI

### Option A — Global install from npm

```bash
npm install -g @ngockhoale/ukit
```

### Option B — From source (repo/development only)

```bash
git clone https://github.com/lengockhoa/UKit.git
cd UKit
yarn install
yarn link
```

You still do **not** need to teach teammates extra UKit commands after this. The command they should remember inside projects is still just:

```bash
ukit install
```

---

## 3. Install UKit into a Project

From the target project root:

```bash
cd /path/to/your/project
ukit install
```

Typical output looks like:

```text
[UKit] Project: my-awesome-app
[UKit] Summary: create=92, update=0, unchanged=0, skip=0
[UKit] Docs baseline ready: docs/PROJECT.md, docs/MEMORY.md, docs/AI_HANDOFF/, docs/WORKLOG.md
[UKit] Fill them once with real project context for the best results.
[UKit] Install completed.
[UKit] Team rule: remember only `ukit install`.
[UKit] Next: if this is the first install, fill the docs baseline once. Then open your AI tool and give a natural-language task.
```

---

## 4. Fill the Docs Baseline Once

After install, complete these files:
- `docs/PROJECT.md` — what this project is, stack, architecture, conventions
- `docs/MEMORY.md` — current state, recent decisions, active tasks
- `docs/WORKLOG.md` — significant implementation history

This gives the AI workspace project context.

---

## 5. Start Working in Natural Language

After `ukit install`, open your AI tool and use plain requests like:
- “review this change”
- “fix this failing test”
- “implement this feature”
- “follow the existing pattern in this repo”

No slash command is required.
You also do **not** need to name skills manually — Claude Code, Codex, and omp should infer and use the right project-local skill from your prompt and the files/tools involved.

---

## 6. Updating UKit

When UKit changes or you want to refresh the workspace, run the **same** command again:

```bash
ukit install
```

That is the whole point: one command for install and refresh.
How the CLI binary itself is installed or refreshed can be handled centrally by maintainers; inside projects, teammates still only need to remember `ukit install`.

---

## 7. Troubleshooting

### `ukit` command not found

Reinstall the CLI globally:

```bash
npm install -g @ngockhoale/ukit
```

### Workspace feels out of date

Rerun:

```bash
ukit install
```

### AI tool lacks project context

Make sure these files exist and are filled in:
- `docs/PROJECT.md`
- `docs/MEMORY.md`
- `docs/WORKLOG.md`

---

## Maintainer Note

Advanced UKit subcommands still exist for maintainers and debugging, but they are intentionally not part of the normal team workflow. The same applies to upstream skill marketplaces, GitHub skill catalogs, and awesome lists: maintainers can mine those sources, but teammates should not need to memorize them.

If you are onboarding developers, keep the message simple:

> install UKit once, then remember only `ukit install`.

## Maintainer runtime checks (optional)

If you are validating the UKit runtime itself, use:

```bash
ukit status
ukit memory list
ukit doctor
```

Normal contributors should still just rerun `ukit install` when they need a refresh.
