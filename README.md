# UKit

UKit is a reusable Claude Code platform for software development projects that installs a full `.claude/` setup into any project.

## Goal
Run one command in any software project root:

- `ukit`

UKit then installs and configures a complete project AI workspace (skills, commands, agents, templates, and supporting config) optimized for implementation-focused engineering work.

## Current Status
UKit is in active design/build stage.

- Platform mode: **Full**
- Distribution target: **Global package**
- Install strategy: **Template rendering** (project-aware output)
- Conflict strategy: **Backup then overwrite**
- Behavior profile: **Balanced, execution-first**
- Primary stack focus: **Frontend + Backend API + PostgreSQL**
- Stack pack selection: **Auto-detect by project**
- Provider compatibility visibility: **Claude + OpenAI + Gemini**
- Documentation governance: **Docs-first + worklog discipline**

## User Flow
1. Install UKit CLI globally.
2. Open a target project in terminal.
3. Run:
   - `ukit`
4. UKit detects project context and renders templates.
5. UKit creates/updates `.claude/` with backup protection for existing files.

## Installed Structure
UKit manages these project-level areas (all inside `.claude/`):

- `.claude/commands/` - Custom slash commands
- `.claude/skills/` - Specialized knowledge and patterns
- `.claude/agents/` - Task-specific agents
- `.claude/hooks/` - Pre/post tool execution hooks (if enabled)
- `.claude/ukit/` - UKit metadata, version, manifests, backups
- `ukit/mcp/` - Multi-model delegation server (optional)
- `ukit/scripts/` - Setup and utility scripts
- `ukit/docs/` - AI documentation (PROJECT.md, MEMORY.md, WORKLOG.md)

## Installer Behavior
- Idempotent install (safe to rerun)
- Timestamped backups before overwrite
- Manifest dependency ordering with validation for missing/cyclic requirements
- Template variable rendering (project name, stack, providers)
- Path safety checks for template and target path traversal
- Support for merge strategies: `overwrite_with_backup`, `skip`, `append`
- Post-install validation report
- Provider readiness reporting in install/diff/doctor output

## Project Documentation Rules
At session start, always read:

- `docs/MEMORY.md`
- `docs/PROJECT.md`

After significant work, update `docs/MEMORY.md` with:

- Decisions made
- Tasks completed
- New learnings

Also record significant execution steps in:

- `docs/WORKLOG.md`

## Commands
- `ukit` or `ukit install`: install/update UKit assets
- `ukit diff`: preview install changes without writing files
- `ukit doctor`: show stack, provider, and docs baseline health checks
- `ukit restore [backupId]`: restore latest or specified UKit backup snapshot
- `ukit uninstall`: remove UKit-managed assets

## Completed Verification Coverage
- Empty project install flow
- Existing `.claude` conflict install with backup creation
- Reinstall idempotency checks (`diff` unchanged after install)
- Restore flow (latest + explicit invalid backup id handling)
- Uninstall correctness with empty-directory cleanup
- Invalid manifest protections (path safety + dependency validation)

## Test Suite
Run `yarn test` to execute the full test suite (Vitest).

- **83 tests** across 7 test files
- Unit tests: manifest validation, path safety, dependency ordering, provider detection, template rendering, diff plan logic
- Integration tests: full install pipeline, backup/restore, uninstall with cleanup

## Multi-Model Delegation (Optional)

**NEW**: UKit now includes an optional MCP (Model Context Protocol) server for multi-model delegation.

### What is MCP Delegation?

Instead of using Claude for everything, delegate specific tasks to specialized models:
- **GPT-5.2**: Code generation, reasoning, debugging, code review
- **Codex-mini**: Simple CRUD code, boilerplate
- **GLM-4.7**: Planning, documentation

### Benefits

- **~45% token savings** (Phase 4: Full Integration)
- **Zero-conflict**: UKit works 100% without MCP
- **Graceful fallback**: MCP errors → Claude implements automatically
- **Production-safe**: Phased rollout with validation

### Setup (Optional)

```bash
# Run automated setup
./ukit/scripts/setup-mcp.sh

# Edit .env with API keys
nano ukit/.env

# Add mcpServers to .claude/settings.local.json (manual step)
```

See `ukit/docs/INSTALL.md` for detailed setup instructions.

### Usage

MCP tools are used automatically when appropriate. Claude decides when to delegate based on:
- Task complexity and scope
- Whether code is isolated (single file)
- Need for file I/O, testing, or Bash operations

Examples:
- `draft_sql()` - Generate PostgreSQL queries with auto-injected conventions
- `gpt_code()` - Generate isolated code > 40 lines
- `plan()` - Create implementation plans for complex tasks
- `review_code()` - First-pass code review
- `brainstorm()` - Explore approaches before implementation

See `ukit/docs/UKIT_USAGE_GUIDE.md` for comprehensive examples.

### Files Included

**Server**:
- `ukit/mcp/delegator/server.py` - FastMCP entry point
- `ukit/mcp/delegator/config.yaml` - Model routing configuration
- `ukit/mcp/delegator/core/` - Configuration, routing, validation
- `ukit/mcp/delegator/tools/` - 11 MCP tools
- `ukit/mcp/delegator/prompts/` - Editable prompt templates
- `ukit/mcp/delegator/conventions/` - Auto-injected project conventions

**Setup**:
- `ukit/scripts/setup-mcp.sh` - Automated setup script
- `.env.example` - Environment template
- `ukit/mcp/delegator/tests/` - Validation tests

**Documentation**:
- `.claude/skills/mcp-delegation/SKILL.md` - Tool reference
- `ukit/docs/UKIT_USAGE_GUIDE.md` - Real-world examples
- `ukit/docs/INSTALL.md` - Installation and setup guide

### Removing MCP

```bash
rm -rf ukit/mcp/ ukit/.env
# Remove mcpServers from .claude/settings.local.json
```

UKit continues working normally without MCP.

## Next Milestones
- Monitor MCP token savings in production
- Add optional language-specialist agent packs (Node/Python/Go/frontend-design) as opt-in
- Tune prompts based on acceptance rate data
