# AGENTS.md — {{project.name}}

## ⚡ Speed Rule

- **Trivial tasks (change text, rename variable, fix typo, toggle flag, adjust spacing) → act directly. No doc reads, no planning. < 30 seconds.**
- Simple tasks (1 file, clear scope) → handle directly, no agents needed.

## Balanced Speed/Quality Policy

- Target latency:
  - Trivial ≤ 10s
  - Simple ≤ 45s
  - Non-trivial ≤ 120s
- Use **rule-first classification**. Only escalate to deeper analysis when risk/ambiguity is real.
- Quality is priority, but avoid default over-analysis.

## Natural-Language Intent Router (no slash commands)

Route by user wording first, then apply complexity guard:

- **Fix/Debug**: fix, bug, error, crash, broken, failing, lỗi, sửa, debug
- **Review/Audit**: review, audit, check quality, kiểm tra, soát code
- **Brainstorm/Design**: brainstorm, idea, design, plan, hướng đi
- **Build/Implement**: implement, feature, add, create, build, làm tính năng
- **Test**: test, spec, coverage, viết test
- **Docs**: docs, README, documentation, tài liệu

If intent confidence is low, ask **one short clarifying question** before acting.
Do not require `/ukit` or any slash command.

## Agent Policy (minimal set)

- Default to direct execution for trivial/simple tasks.
- Keep specialist use minimal: `feature-implementer` (build/test/docs) and `bug-debugger` (fix/debug).
- Do not depend on orchestrator/reviewer/documenter/library agents for normal workflow.

## Graduated Doc Budget (rule-first)

- **Trivial**: read 0 docs.
- **Simple**: read `docs/MEMORY.md` only (constraints + known bugs sections first).
- **Non-trivial**: read `docs/MEMORY.md` + `docs/PROJECT.md` + `docs/CODE_MAP.md`.
- **WORKLOG**: read only recent, relevant entries when continuing prior work/debugging.

### Debug fast path (index-first)

- For bug/debug intents, run index triage before deep reading:
  1. `node .claude/ukit/index/build-index.mjs` (or `node .claude/ukit/index/refresh-index.mjs`)
  2. `node .claude/ukit/index/triage.mjs "<error signature>"`
  3. Open top 1-3 suspect files first
- Escalate to deep-dive docs/source only after 2 failed 15-minute loops or when bug is flaky/race/timeout.

Escalate doc tier only if:
- confidence is low, or
- request is ambiguous with multiple valid interpretations, or
- high-risk scope (security, migrations, data loss, auth, uninstall/core FS logic), or
- source/doc mismatch needs clarification.

## Operating Rules

- Keep scope tight to requested behavior.
- Prefer the smallest correct change set.
- Reuse existing code paths before creating new ones.
- Preserve security basics (validation, injection-safe changes).
- Add/update tests when touched behavior is already covered.
- Record significant implementation steps in `docs/WORKLOG.md` (non-trivial or notable changes).
- If source contradicts docs → **update docs immediately**. Source is always truth.
- Use `{{runtime.packageManager}}` as the package manager.
- If a request is ambiguous or has multiple valid interpretations, ask a short clarifying question before changing code.
- For destructive or high-risk terminal actions, explain risk briefly and ask the user to run the command manually.

## Environment Snapshot

- Project name: {{project.name}}
- Detected packs: {{project.stack}}
- Frontend detected: {{stack.frontend}}
- Backend API detected: {{stack.backendApi}}
- PostgreSQL detected: {{stack.postgres}}
- Package manager: {{runtime.packageManager}}

## Skills

Skills are available in `.claude/skills/` (canonical). Adapter paths (for example `.antigravity/skills/`) may also be created depending on selected install tools.

### DuraOne Skill — Critical for DuraOne Projects

When working on DuraOne projects (FE_DuraOne, BE_DuraOne) or projects following this style,
**ALWAYS read `.claude/skills/duraone/SKILL.md` before writing any code.**

Reference files by domain:
- `.claude/skills/duraone/references/frontend.md` — Vue 3 Options API, no imports (Nuxt auto-import), **dayjs for all datetime**
- `.claude/skills/duraone/references/backend.md`  — Python Sanic/asyncpg
- `.claude/skills/duraone/references/sql.md`      — PostgreSQL: varchar/numeric/boolean only, UUID PK
- `.claude/skills/duraone/references/workflow.md` — Full feature workflow (SQL → BE → FE)

## Completion Checklist

- Requirements implemented
- No unrelated changes
- Verification commands executed and reported (run applicable checks: `{{runtime.packageManager}} test`, `{{runtime.packageManager}} lint`, `{{runtime.packageManager}} typecheck`)
