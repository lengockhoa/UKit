# AGENTS.md — {{project.name}}

## ⚡ Speed Rule

- **Trivial tasks (change text, rename variable, fix typo, toggle flag, adjust spacing) → act directly. No doc reads, no planning. < 30 seconds.**
- Simple tasks (1 file, clear scope) → handle directly, no agents needed.

## Context to Load First — Graduated by Task Size

- **Trivial** (< 30s — typo, rename, toggle): skip docs entirely.
- **Simple** (1 file, clear scope): read `docs/MEMORY.md` only — quick constraints check.
- **Non-trivial** (multi-file, unclear scope, bugs): full sequence:
  - `docs/MEMORY.md` — decisions, constraints, known bugs
  - `docs/PROJECT.md` — architecture, business rules, dangerous areas
  - `docs/CODE_MAP.md` — structural index (if it exists)
  - `docs/WORKLOG.md` — when continuing prior work or debugging

## Operating Rules

- Keep scope tight to requested behavior.
- Prefer the smallest correct change set.
- Reuse existing code paths before creating new ones.
- Preserve security basics (validation, injection-safe changes).
- Add/update tests when touched behavior is already covered.
- **ALWAYS record implementation steps in `docs/WORKLOG.md`** — mandatory after every non-trivial task.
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

## External Model Delegation (Optional)

When MCP delegator server is available (see `.claude/skills/mcp-delegation/SKILL.md`):

**Tools**: plan, validate_plan, gpt_code, gpt_reason, codex_code, batch_code, draft_sql, write_doc, review_code, brainstorm, mcp_health

**When to use MCP**:

- Isolated code generation > 40 lines (single file, clear scope)
- SQL queries (any complexity — conventions auto-injected)
- Documentation generation (README, API docs, specs)
- Code review first-pass
- Brainstorming approaches

**When NOT to use MCP**:

- Trivial/simple tasks (overhead > savings)
- Multi-file changes (need file I/O coordination)
- Tasks requiring Bash/testing
- Context > 200 tokens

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

## Skills

Skills are available in `.claude/skills/` (canonical). Adapter paths (for example `.antigravity/skills/`) may also be created depending on selected install tools.

## Completion Checklist

- Requirements implemented
- No unrelated changes
- Verification commands executed and reported (run applicable checks: `{{runtime.packageManager}} test`, `{{runtime.packageManager}} lint`, `{{runtime.packageManager}} typecheck`)
