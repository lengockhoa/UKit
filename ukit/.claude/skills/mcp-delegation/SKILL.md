---
name: mcp-delegation
description: Delegate code generation, SQL, docs, review, brainstorm to external models via MCP. Saves ~45% Claude tokens. Optional — UKit works without it.
---

# MCP Delegation Skill

Multi-model delegation for token savings without sacrificing quality.

## When NOT to use MCP

- **Trivial tasks** (≤5 lines, typos, simple edits)
- **Code < threshold** (40 lines initially, 20 lines after stable)
- **Multi-file changes** (need file I/O coordination)
- **Needs Bash/testing** (only Claude has Bash access)
- **Large context needed** (> 200 tokens context)
- **Cross-module bugs** (need to read multiple files)

## When to use MCP

- **Isolated code** > threshold (single file, clear scope)
- **SQL queries** (any complexity - conventions auto-injected)
- **Documentation** (readme, API docs, specs, changelogs)
- **Code review** (first-pass review before Claude deep-dive)
- **Brainstorming** (explore approaches before implementation)
- **Planning** (Standard/Complex tasks - not Trivial)
- **Debug reasoning** (analyze without running code)

## Context Guidelines

**< 200 tokens** - Send ONLY:
- Type definitions, interfaces
- Function signatures
- Schema table/column names
- Example code for style matching (~50 tokens)

**DO NOT send**:
- Full file contents
- Import statements
- Comments and documentation
- File paths (unless in schema_info)

## Available Tools

### `plan(task, context?, constraints?)`
**Model**: GLM-4.7 (TEXT ONLY - no images)
**Use**: Standard/Complex tasks only

Generates implementation plan compatible with executing-plans workflow.

**Example**:
```
plan(
  task="Create user authentication system with JWT",
  context="Express.js backend, PostgreSQL database",
  constraints="Must work with existing session middleware"
)
```

### `validate_plan(plan, original_task)`
**Model**: GPT-5.2
**Use**: Only if plan has > 3 tasks

Validates plan quality and suggests improvements.

### `gpt_code(task, language, context?, example_code?)`
**Model**: GPT-5.2
**Use**: Isolated code > threshold (40 lines → 20 lines after stable)

Generates production-ready code with auto-injected conventions.

**Languages**: typescript, javascript, sql, python, html, css

**Example**:
```
gpt_code(
  task="Create a function to validate email format and check if domain exists",
  language="typescript",
  context="interface User { email: string; }",
  example_code="export const validatePhone = (phone: string): boolean => { ... }"
)
```

### `gpt_reason(question, context?, mode)`
**Model**: GPT-5.2
**Modes**: debug, compare, analyze, explain

Provides structured reasoning and analysis.

**Example**:
```
gpt_reason(
  question="Why is my query slow? It takes 5 seconds on 10k rows",
  context="SELECT * FROM orders WHERE user_id = $1 ORDER BY created_date",
  mode="debug"
)
```

### `codex_code(task, language, context?)`
**Model**: Codex
**Use**: CRUD, boilerplate, utilities < 50 lines

Simple code generation.

**Example**:
```
codex_code(
  task="Create a GET endpoint /users/:id that returns user by ID",
  language="typescript",
  context="Using Express.js"
)
```

### `batch_code(tasks_json, shared_context?)`
**Model**: Auto-route (simple→Codex, complex→GPT)
**Use**: 2+ related tasks (e.g., 3 CRUD endpoints)

Generates multiple code blocks in one API call.

**Example**:
```
batch_code(
  tasks_json='[
    {"task": "Create GET /products", "language": "typescript"},
    {"task": "Create POST /products", "language": "typescript"},
    {"task": "Create DELETE /products/:id", "language": "typescript"}
  ]',
  shared_context="Express.js REST API with PostgreSQL"
)
```

### `draft_sql(requirement, schema_info?, complexity?)`
**Model**: Auto-route (simple/medium→Codex, complex→GPT)
**Use**: Any SQL query

Generates PostgreSQL query with:
- Full conventions auto-injected
- Server-side validation
- Warning if banned types detected

**Example**:
```
draft_sql(
  requirement="Get all active users with their total order count and last order date",
  schema_info="Tables: users (id_users, username, is_active), orders (id_orders, id_users, created_date)",
  complexity="medium"
)
```

### `write_doc(doc_type, content_brief, language?)`
**Model**: GLM-4.7 (TEXT ONLY - no images)
**Types**: readme, api_doc, tech_spec, changelog
**Languages**: en, vi

Generates formatted documentation.

**Example**:
```
write_doc(
  doc_type="api_doc",
  content_brief="User authentication API: POST /login (email, password), POST /register (email, password, username), POST /logout",
  language="en"
)
```

### `review_code(code, language, focus_areas?)`
**Model**: GPT-5.2
**Focus**: security, performance, readability, all

Returns CRITICAL/WARNING/SUGGESTION or "PASS".

**Example**:
```
review_code(
  code="const query = `SELECT * FROM users WHERE id = ${userId}`",
  language="javascript",
  focus_areas="security"
)
```

### `brainstorm(idea, project_context?, constraints?)`
**Model**: GPT-5.2
**Use**: /ukit:brainstorm delegation

Returns 3 approaches + recommendation + milestone + next step.

**Example**:
```
brainstorm(
  idea="Add real-time notifications to our app",
  project_context="Vue.js frontend, Express backend, PostgreSQL",
  constraints="Must work on mobile browsers, no native apps"
)
```

### `mcp_health()`
**Model**: None (internal check)

Checks all models' availability and latency.

## Usage Patterns by Agent

### feature-implementer
1. Read files (Claude)
2. If plan needed: `plan()` → `validate_plan()` if > 3 tasks
3. For each task:
   - Isolated code? → `gpt_code()` or `codex_code()`
   - Multi-file? → Claude implements
4. Integrate code (Claude - Edit/Write)
5. Test (Claude - Bash)

### bug-debugger
1. Reproduce bug (Claude - Read + Bash)
2. Trace execution (Claude - Read)
3. Analyze: `gpt_reason(mode="debug")`
4. Fix:
   - Single file? → `gpt_code()` or `codex_code()`
   - Multi-file? → Claude
5. Verify (Claude - Bash)

### postgres-specialist
1. Read schema (Claude)
2. `draft_sql()`
3. Review output + validation warnings
4. Verify with EXPLAIN (Claude - Bash)
5. Apply changes (Claude - Edit/Write)

### documenter
1. Read code (Claude)
2. Summarize to ~200 tokens
3. `write_doc()`
4. Review output (Claude)
5. Save (Claude - Write)

### quality-reviewer
1. Read code (Claude)
2. First-pass: `review_code()`
3. Claude deep-review on CRITICAL items only
4. Provide verdict

## Graceful Degradation

**All MCP errors auto-fallback to Claude**:
- `[MCP_TIMEOUT]` → Claude implements
- `[MCP_ERROR]` → Claude implements
- `[MCP_RATE_LIMIT]` → Claude implements
- Session NEVER interrupted

## Max 2 Retries

If MCP output is wrong 2 times → Claude implements. Don't retry further.

## Critical Rules

1. **NEVER apply MCP output without reading/verifying first**
2. **NO images to plan() or write_doc()** - GLM is text-only
3. **Test MCP code > 50 lines before committing**
4. **Context < 200 tokens** - send minimal info
5. **MCP error → implement immediately** - don't ask user
6. **draft_sql() has auto-validation** - always check warnings
7. **Don't send full files to MCP** - send interfaces/types only

## Integration with Workflows

### executing-plans
`plan()` output is compatible. Agent:
1. Loads plan
2. Executes tasks in batches
3. Uses MCP for isolated tasks

### subagent-driven-development
Subagents have MCP access (global tools):
- Subagent uses `gpt_code()` → implements
- code-reviewer uses `review_code()` → suggests fixes
- Fix subagent uses `gpt_code()` → applies fixes

## Token Savings

Expected savings (Phase 4: Full Integration):
- Feature implementation: ~60%
- SQL queries: ~56%
- Documentation: ~63%
- Code review: ~38%
- Bug fixes: ~38%
- Brainstorming: ~75%

**Overall**: ~45% token reduction

## Troubleshooting

**MCP tools not appearing**:
- Check `.claude/settings.local.json` has `mcpServers` configured
- Run `mcp_health()` to verify models accessible
- Check `.env` has valid API keys

**Validation warnings on SQL**:
- Review warnings carefully
- Common: banned types (INTEGER→VARCHAR), RETURNS TABLE→RETURNS SETOF
- Fix before applying to database

**Code style mismatch**:
- Use `example_code` parameter with 1 function from project
- Phase 3: Only for new files (style less critical)
- Phase 4: Report pattern for tuning

**Rate limit errors**:
- Default: 10 calls/minute per model
- Batch related tasks with `batch_code()`
- Use `mcp_health()` before batch operations
