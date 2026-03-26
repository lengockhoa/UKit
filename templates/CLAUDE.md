# CLAUDE.md — {{project.name}}

## ⚡ Speed Rule

- **Trivial tasks (change text, rename variable, fix typo, toggle flag) → act directly. No doc reads, no agents. < 30 seconds.**
- Simple tasks (1 file, clear scope) → handle directly or 1 specialist. No planning.

## Balanced Speed/Quality Policy

- Target latency: Trivial ≤ 10s, Simple ≤ 45s, Non-trivial ≤ 120s.
- Apply rule-first classification; escalate analysis only on ambiguity/risk.
- If confidence is low, ask one short clarify question before deep analysis.

## Intent Router (natural language)

- fix/debug signals → treat as bug-fix flow
- review/audit signals → treat as code-review flow
- brainstorm/idea/design signals → ideation flow
- build/implement/add/create signals → implementation flow
- test/spec signals → test flow
- docs/readme/documentation signals → docs flow

If signals are mixed or unclear, ask one short clarify question first.
No slash command is required.

## Project Snapshot

- Project: {{project.name}} | Root: {{project.root}}
- Packs: {{project.stack}} | Frontend: {{stack.frontend}} | Backend API: {{stack.backendApi}} | PostgreSQL: {{stack.postgres}}
- Package manager: {{runtime.packageManager}} | OS: {{runtime.os}} | Node: {{runtime.nodeVersion}} | Provider: {{providers.unic}}

## Rules

- Doc budget:
  - Trivial: no docs
  - Simple: `docs/MEMORY.md` only
  - Non-trivial: `docs/MEMORY.md` + `docs/PROJECT.md` + `docs/CODE_MAP.md`
  - `docs/WORKLOG.md`: only recent relevant entries when needed
- Escalate reading only for high-risk scope (security/data-loss/auth/migration/uninstall-core).
- For bugfix work, do index-first triage before deep reading:
  - `node .claude/ukit/index/build-index.mjs` (or `node .claude/ukit/index/refresh-index.mjs`)
  - `node .claude/ukit/index/triage.mjs "<error signature>"`
  - open top 1-3 suspect files first
- Always log significant work in `docs/WORKLOG.md`.
- Reuse existing code. Keep changes scoped. Use `{{runtime.packageManager}}`.

## DuraOne Skill — Phong Cách Code Cá Nhân

Khi làm việc trên các dự án DuraOne hoặc dự án theo phong cách này,
**LUÔN đọc và áp dụng skill tại `.claude/skills/duraone/SKILL.md`** trước khi code bất kỳ thứ gì.

Reference files:
- `.claude/skills/duraone/references/frontend.md` — Vue 3 Options API, no imports (Nuxt auto-import), dayjs for all datetime
- `.claude/skills/duraone/references/backend.md`  — Python Sanic/asyncpg patterns
- `.claude/skills/duraone/references/sql.md`      — PostgreSQL: varchar/numeric/boolean only, UUID PK
- `.claude/skills/duraone/references/workflow.md` — Project workflow
