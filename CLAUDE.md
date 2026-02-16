# CLAUDE.md — @ukit/cli

## Project Snapshot
- Project: @ukit/cli | Root: /Users/lenk/DATA/WORKING/AI PROJECT/UKit
- Packs: core | Frontend: false | Backend API: false | PostgreSQL: false
- Package manager: yarn | OS: darwin | Node: v20.18.1 | Provider: true

## Rules
- **Trivial tasks (change color, label, text, typo) → act directly. No doc reads, no agents.**
- For non-trivial work, read `ukit/docs/PROJECT.md` and `ukit/docs/MEMORY.md` first.
- Reuse existing code. Keep changes scoped. Use `yarn`.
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
# CLAUDE.md — @ukit/cli

## Project Snapshot
- Project: @ukit/cli | Root: /Users/lenk/DATA/WORKING/AI PROJECT/UKit
- Packs: core | Frontend: false | Backend API: false | PostgreSQL: false
- Package manager: yarn | OS: darwin | Node: v20.18.1 | Provider: true

## Rules
- **Trivial tasks (change color, label, text, typo) → act directly. No doc reads, no agents.**
- For non-trivial work, read `docs/PROJECT.md` and `docs/MEMORY.md` first.
- Reuse existing code. Keep changes scoped. Use `yarn`.
- Log significant work in `docs/WORKLOG.md`.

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
# CLAUDE.md — @ukit/cli

## Project Snapshot
- Project: @ukit/cli | Root: /Users/lenk/DATA/WORKING/AI PROJECT/UKit
- Packs: core | Frontend: false | Backend API: false | PostgreSQL: false
- Package manager: yarn | OS: darwin | Node: v20.18.1 | Provider: true

## Rules
- **Trivial tasks (change color, label, text, typo) → act directly. No doc reads, no agents.**
- For non-trivial work, read `docs/PROJECT.md` and `docs/MEMORY.md` first.
- Reuse existing code. Keep changes scoped. Use `yarn`.
- Log significant work in `docs/WORKLOG.md`.
# CLAUDE.md — @ukit/cli

## Project Snapshot
- Project: @ukit/cli | Root: /Users/lenk/DATA/WORKING/AI PROJECT/UKit
- Packs: core | Frontend: false | Backend API: false | PostgreSQL: false
- Package manager: yarn | OS: darwin | Node: v20.18.1 | Provider: UNIC

## Rules
- **Trivial tasks (change color, label, text, typo) → act directly. No doc reads, no agents.**
- For non-trivial work, read `docs/PROJECT.md` and `docs/MEMORY.md` first.
- Reuse existing code. Keep changes scoped. Use `yarn`.
- Log significant work in `docs/WORKLOG.md`.
