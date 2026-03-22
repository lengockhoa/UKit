# CLAUDE.md — {{project.name}}

## ⚡ Speed Rule

- **Trivial tasks (change text, rename variable, fix typo, toggle flag) → act directly. No doc reads, no agents. < 30 seconds.**
- Simple tasks (1 file, clear scope) → handle directly or 1 specialist. No planning.

## Project Snapshot

- Project: {{project.name}} | Root: {{project.root}}
- Packs: {{project.stack}} | Frontend: {{stack.frontend}} | Backend API: {{stack.backendApi}} | PostgreSQL: {{stack.postgres}}
- Package manager: {{runtime.packageManager}} | OS: {{runtime.os}} | Node: {{runtime.nodeVersion}} | Provider: {{providers.unic}}

## Rules

- **ALWAYS read `docs/` first** — graduated by task size:
  - Trivial (< 30s): skip docs.
  - Simple (1 file, clear scope): quick scan `MEMORY.md` only.
  - Non-trivial: full sequence `MEMORY.md` → `PROJECT.md` → `CODE_MAP.md` → `WORKLOG.md`.
- **ALWAYS log work in `docs/WORKLOG.md`** — mandatory after every non-trivial task. Docs are the center.
- Reuse existing code. Keep changes scoped. Use `{{runtime.packageManager}}`.

