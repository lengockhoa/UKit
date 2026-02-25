# UKit

UKit is a multi-tool AI workspace platform that installs a complete `.claude/` setup into any project — with automatic adapter configurations for **Claude Code**, **OpenAI Codex**, **Kilo Code**, and **Google Antigravity**.

## Goal
Run one command in any software project root:

- `ukit`

UKit then installs and configures a complete project AI workspace (skills, commands, agents, templates, and supporting config) optimized for implementation-focused engineering work. The same skills work across all supported AI coding tools — no duplication needed.

## Current Status
UKit is in active design/build stage.

- Platform mode: **Full**
- Distribution target: **Global package**
- Install strategy: **Template rendering** (project-aware output)
- Conflict strategy: **Backup then overwrite**
- Behavior profile: **Balanced, execution-first**
- Primary stack focus: **Frontend + Backend API + PostgreSQL**
- Stack pack selection: **Auto-detect by project**
- Multi-tool support: **Claude Code + Codex + Kilo Code + Antigravity**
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

**Core (Claude Code)**:
- `.claude/commands/` - Custom slash commands
- `.claude/skills/` - Specialized knowledge and patterns (canonical source)
- `.claude/agents/` - Task-specific agents
- `.claude/hooks/` - Pre/post tool execution hooks
- `CLAUDE.md` - Claude Code project instructions
- `AGENTS.md` - Cross-tool instructions (Codex, Kilo, Antigravity)

**Multi-tool Adapters** (auto-generated, share skills via symlinks):
- `.agents/skills/` → symlink to `.claude/skills/` (Codex)
- `.codex/config.toml` - Codex project settings
- `.kilocode/skills/` → symlink to `.claude/skills/` (Kilo Code)
- `.kilocode/rules/` - Kilo Code rules
- `.kilocode/mcp.json` - Kilo Code MCP config
- `.antigravity/skills/` → symlink to `.claude/skills/` (Antigravity)
- `.antigravity/rules/` - Antigravity rules

**Metadata & Support**:
- `ukit/.ukit/` - UKit metadata, version, manifests, backups
- `ukit/mcp/` - Multi-model delegation server (optional)
- `ukit/scripts/` - Setup and utility scripts
- `docs/` - AI documentation (PROJECT.md, MEMORY.md, WORKLOG.md)

## Installer Behavior
- Idempotent install (safe to rerun)
- Timestamped backups before overwrite
- Manifest dependency ordering with validation for missing/cyclic requirements
- Template variable rendering (project name, stack, providers)
- Path safety checks for template and target path traversal
- Support for merge strategies: `overwrite_with_backup`, `skip`, `append`, `prepend`
- Directory symlinks for cross-tool skill sharing (symlinks on macOS/Linux, junctions on Windows)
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
- Multi-tool adapter creation (symlinks, configs, rules)
- Symlink resolution and idempotency
- Backup skip for link entries (symlinks can't be file-copied)

## Test Suite
Run `yarn test` to execute the full test suite (Vitest).

- **102 tests** across 8 test files
- Unit tests: manifest validation, path safety, dependency ordering, provider detection, template rendering, diff plan logic, directory link operations
- Integration tests: full install pipeline, multi-tool adapters, backup/restore, uninstall with cleanup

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

See `docs/INSTALL.md` for detailed setup instructions.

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

See `docs/UKIT_USAGE_GUIDE.md` for comprehensive examples.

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
- `docs/UKIT_USAGE_GUIDE.md` - Real-world examples
- `docs/INSTALL.md` - Installation and setup guide

### Removing MCP

```bash
rm -rf ukit/mcp/ ukit/.env
# Remove mcpServers from .claude/settings.local.json
```

UKit continues working normally without MCP.

## Multi-Tool Support

UKit generates adapter configurations so the same project works with any supported AI coding tool:

| Tool | Instructions | Skills | Config |
|------|-------------|--------|--------|
| Claude Code | `CLAUDE.md` | `.claude/skills/` (canonical) | `.claude/settings.json` |
| OpenAI Codex | `AGENTS.md` | `.agents/skills/` (symlink) | `.codex/config.toml` |
| Kilo Code | `AGENTS.md` | `.kilocode/skills/` (symlink) | `.kilocode/rules/`, `.kilocode/mcp.json` |
| Antigravity | `AGENTS.md` | `.antigravity/skills/` (symlink) | `.antigravity/rules/`, `.antigravity/README.md` |

All tools share the same SKILL.md format. Skills are authored once in `.claude/skills/` and symlinked into each tool's discovery path.

## Next Milestones
- Monitor MCP token savings in production
- Add optional language-specialist agent packs (Node/Python/Go/frontend-design) as opt-in
- Tune prompts based on acceptance rate data
