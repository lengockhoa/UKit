# CLAUDE.md — {{project.name}}

## Project Snapshot
- Project: {{project.name}} | Root: {{project.root}}
- Packs: {{project.stack}} | Frontend: {{stack.frontend}} | Backend API: {{stack.backendApi}} | PostgreSQL: {{stack.postgres}}
- Package manager: {{runtime.packageManager}} | OS: {{runtime.os}} | Node: {{runtime.nodeVersion}} | Provider: {{providers.unic}}

## Rules
- **Trivial tasks (change color, label, text, typo) → act directly. No doc reads, no agents.**
- For non-trivial work, read `docs/PROJECT.md` and `docs/MEMORY.md` first.
- Reuse existing code. Keep changes scoped. Use `{{runtime.packageManager}}`.
- Log significant work in `docs/WORKLOG.md`.
