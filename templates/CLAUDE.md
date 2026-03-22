# CLAUDE.md — {{project.name}}

## ⚡ Speed Rule

- **Trivial tasks (change text, rename variable, fix typo, toggle flag) → act directly. No doc reads, no agents, no MCP. < 30 seconds.**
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

## External Model Delegation (Optional)

When MCP delegator server is available (see `.claude/skills/mcp-delegation/SKILL.md`):

**Tools**: plan, validate_plan, gpt_code, gpt_reason, codex_code, batch_code, draft_sql, write_doc, review_code, brainstorm, mcp_health

**Hard Rules**:

1. NEVER use MCP for Trivial tasks (overhead > savings)
2. NEVER apply MCP output without reading and verifying first
3. NEVER send images to plan() or write_doc() — GLM is text-only
4. Max 2 retries — fail twice → implement manually, no user prompt
5. MCP error → implement immediately, session NEVER interrupted
6. draft_sql() has auto-injected conventions — ALWAYS verify output matches conventions
7. MCP code > 50 lines → test BEFORE committing
8. Context sent to MCP < 200 tokens — interfaces/types/signatures only
9. NEVER send full file contents to MCP tools

Details: `.claude/skills/mcp-delegation/SKILL.md`
