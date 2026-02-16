# CLAUDE.md — {{project.name}}

## Project Snapshot
- Project: {{project.name}} | Root: {{project.root}}
- Packs: {{project.stack}} | Frontend: {{stack.frontend}} | Backend API: {{stack.backendApi}} | PostgreSQL: {{stack.postgres}}
- Package manager: {{runtime.packageManager}} | OS: {{runtime.os}} | Node: {{runtime.nodeVersion}} | Provider: {{providers.unic}}

## Rules
- **Trivial tasks (change color, label, text, typo) → act directly. No doc reads, no agents.**
- For non-trivial work, read `ukit/docs/PROJECT.md` and `ukit/docs/MEMORY.md` first.
- Reuse existing code. Keep changes scoped. Use `{{runtime.packageManager}}`.
- Log significant work in `ukit/docs/WORKLOG.md`.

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

**MCP Phase: Shadow Mode** (Week 1-2)
- MCP output = reference only. DO NOT apply directly.
- When receiving MCP output: read → implement based on output → compare.
- Track: acceptance rate, SQL compliance, style match, crashes.
- Exit criteria: 80% acceptance, 95% SQL compliance, 0 crashes.

Details: `.claude/skills/mcp-delegation/SKILL.md`
