# Installation Guide

Complete guide for installing, updating, and removing UKit-based projects.

## Table of Contents

1. [Initial Installation](#initial-installation)
2. [Setting Up MCP (Optional)](#setting-up-mcp-optional)
3. [Updating the Project](#updating-the-project)
4. [Removing/Uninstalling](#removinguninstalling)
5. [Troubleshooting](#troubleshooting)

---

## Initial Installation

> Scope note: This guide covers **UKit CLI workspace setup** (`.claude/`, `.antigravity/`, `ukit/`, `docs/`).
> Application runtime setup (`.env`, database, server) depends on your target project and is optional here.

### Prerequisites

**Required**:
- **Node.js** 18+ and **yarn**
- **Git**
- **Code editor** (VS Code recommended for Claude Code extension)

**Optional** (for MCP multi-model delegation):
- **Python 3.10+** (for MCP server)
- **API Keys** for OpenAI and GLM models

### Step 1: Install Dependencies

```bash
# Install Node.js dependencies
yarn install

# Verify installation
yarn test
```

**Expected output**: All tests pass ✓

### Step 2: Install UKit Workspace Files

```bash
# Install/update UKit files into current project
ukit install
```

This command creates/updates the UKit workspace structure (including `.claude/`, `.antigravity/`, `ukit/`, and `docs/`).

### Step 3: Set Up Claude Code (Recommended)

**Install Claude Code Extension**:
1. Open VS Code
2. Install "Claude Code" extension
3. Sign in with your Anthropic account

**Verify Setup**:
```bash
# In your project terminal
claude --version
```

**First conversation**:
```
Open Claude Code in VS Code
Type: /ukit
Claude should recognize UKit commands and skills
```

---

## Setting Up MCP (Optional)

MCP (Multi-Model Delegation) saves ~45% Claude tokens by delegating code generation, SQL, docs, and reviews to specialized models. **UKit works perfectly without MCP** - this is purely optional for token optimization.

### Prerequisites for MCP

1. **Python 3.10+** installed
2. **API Keys**:
   - OpenAI-compatible endpoint (for GPT-5.2, Codex)
   - GLM endpoint (for GLM-4.7)

### MCP Step 1: Run Setup Script

```bash
# Run automated setup
./.claude/ukit/scripts/setup-mcp.sh
```

**What it does**:
- ✓ Checks Python version
- ✓ Creates virtual environment at `.claude/ukit/mcp/.venv/`
- ✓ Installs dependencies (FastMCP, OpenAI SDK, PyYAML)
- ✓ Copies `.claude/.claude/ukit/.env.example` to `.claude/ukit/.env` if needed
- ✓ Validates configuration

### MCP Step 2: Configure API Keys

```bash
# Edit .claude/ukit/.env file
nano .claude/ukit/.env
```

**Add MCP credentials**:
```bash
# OpenAI-compatible endpoint (for GPT-5.2 and Codex)
OPENAI_API_KEY=your-openai-api-key-here
OPENAI_BASE_URL=https://openai.unicjsc.com/v1

# GLM endpoint (for planning and docs)
GLM_API_KEY=your-glm-api-key-here
GLM_BASE_URL=https://openai.unicjsc.com/v1
```

**IMPORTANT**: Never commit `.env` or `.claude/ukit/.env` to git! They are already in `.gitignore`.

### MCP Step 3: Register MCP Server in Claude Code

**Manual step** (protect-files.sh prevents auto-edit):

Edit `.claude/settings.local.json`:
```json
{
  "permissions": {
    "allow": ["...existing permissions..."]
  },
  "mcpServers": {
    "delegator": {
      "command": "./.claude/ukit/mcp/.venv/bin/python",
      "args": ["./.claude/ukit/mcp/delegator/server.py"]
    }
  }
}
```

**Note**: `settings.local.json` is git-ignored (per-machine config).

### MCP Step 4: Verify MCP Setup

```bash
# Test MCP server manually
.claude/ukit/mcp/.venv/bin/python .claude/ukit/mcp/delegator/server.py --help
```

**In Claude Code**:
```
Open Claude Code
Type: mcp_health()
You should see all models reporting status
```

**Expected output**:
```
MCP Health Status:
  gpt52: ✓ (250ms)
  codex: ✓ (180ms)
  glm: ✓ (120ms)

All models operational.
```

### Troubleshooting MCP Setup

**Python not found**:
```bash
# macOS
brew install python@3.11

# Ubuntu
sudo apt install python3.11 python3.11-venv
```

**Virtual environment issues**:
```bash
# Remove and recreate
rm -rf .claude/ukit/mcp/.venv
./.claude/ukit/scripts/setup-mcp.sh
```

**API key errors**:
- Check `.claude/ukit/.env` has valid keys
- No quotes around keys: `API_KEY=abc123` (not `"abc123"`)
- Keys don't contain placeholder text like "your-key-here"

**MCP tools not appearing in Claude Code**:
- Restart Claude Code / VS Code
- Verify `mcpServers` in `.claude/settings.local.json`
- Check `.claude/ukit/mcp/.venv/bin/python .claude/ukit/mcp/delegator/server.py` runs without errors

---

## Updating the Project

### Regular Updates (Code Changes)

```bash
# Pull latest changes
git pull origin main

# Update dependencies
yarn install

# Run migrations (if new migrations exist)
yarn migrate

# Restart application
yarn dev
```

### Update After UKit Changes

If UKit CLI or templates were updated:

```bash
# Pull latest
git pull origin main

# Re-run UKit install (if needed)
# This updates .claude/ files from templates
ukit install

# Review changes before accepting
# UKit creates backups in .claude/ukit/.ukit/backups/
```

### Update MCP (if using)

```bash
# Pull latest MCP changes
git pull origin main

# Update Python dependencies
.claude/ukit/mcp/.venv/bin/pip install --upgrade -r .claude/ukit/mcp/delegator/requirements.txt

# Restart Claude Code to reload MCP server
```

### Update Conventions

If project conventions changed (e.g., new SQL patterns):

```bash
# Update convention files
# Located in: .claude/ukit/mcp/delegator/conventions/

# Edit the relevant file
nano .claude/ukit/mcp/delegator/conventions/sql.txt

# Changes take effect immediately (no restart needed)
# Next MCP call will use updated conventions
```

---

## Removing/Uninstalling

### Remove MCP Only (Keep Project)

```bash
# Remove MCP directory
rm -rf .claude/ukit/mcp/

# Remove .claude/ukit/.env (if it only contains MCP keys)
# BE CAREFUL: Check if .claude/ukit/.env has other important variables!
# You can also just remove MCP-specific keys from .claude/ukit/.env

# Remove mcpServers from .claude/settings.local.json
# Edit .claude/settings.local.json and delete:
#   "mcpServers": { "delegator": {...} }

# Restart Claude Code
```

**Result**: Project continues working normally. Claude handles everything without MCP delegation.

### Remove Entire Project

```bash
# Stop any running processes
# (Press Ctrl+C in terminals)

# Drop database (if applicable)
dropdb your_database_name

# Remove project directory
cd ..
rm -rf <your-project-name>

# Remove any global installs (if applicable)
# yarn global remove <package-name>
```

### Clean Reinstall

```bash
# Remove dependencies and caches
rm -rf node_modules
rm -rf .claude/ukit/mcp/.venv
rm -rf .claude/ukit/.ukit/backups
rm -rf .claude/ukit/.ukit/history

# Remove environment files
rm .env .claude/ukit/.env

# Reinstall from scratch
yarn install
cp .claude/.claude/ukit/.env.example .claude/ukit/.env
# Edit .claude/ukit/.env with your configuration

# (Optional) Reinstall MCP
./.claude/ukit/scripts/setup-mcp.sh
```

---

## Troubleshooting

### Common Issues

#### "Module not found" errors

```bash
# Reinstall dependencies
rm -rf node_modules
yarn install
```

#### Database connection errors

```bash
# Check PostgreSQL is running
pg_isready

# Verify DATABASE_URL in .env
# Format: postgresql://user:password@host:port/database

# Test connection
psql $DATABASE_URL
```

#### Port already in use

```bash
# Find process using port 3000
lsof -i :3000

# Kill process
kill -9 <PID>

# Or use different port in .env
PORT=3001
```

#### MCP server not starting

```bash
# Check Python version
python3 --version
# Must be 3.10+

# Reinstall MCP dependencies
.claude/ukit/mcp/.venv/bin/pip install --upgrade -r .claude/ukit/mcp/delegator/requirements.txt

# Check for errors
.claude/ukit/mcp/.venv/bin/python .claude/ukit/mcp/delegator/server.py
```

#### Git conflicts during update

```bash
# Stash your changes
git stash

# Pull updates
git pull origin main

# Reapply your changes
git stash pop

# Resolve conflicts manually if any
```

### Getting Help

**Check documentation**:
- `docs/PROJECT.md` - Project overview and architecture
- `docs/MEMORY.md` - Current state and recent changes
- `docs/UKIT_USAGE_GUIDE.md` - Usage examples
- `.claude/skills/` - Available skills and patterns

**In Claude Code**:
```
@docs/INSTALL.md

I'm having trouble with [describe your issue]
```

**Project-specific issues**:
- Check project README
- Review error logs
- Search project issues/documentation

---

## Advanced Configuration

### Using Different Model Endpoints

Edit `.claude/ukit/mcp/delegator/config.yaml`:
```yaml
models:
  gpt52:
    base_url: "https://your-custom-endpoint.com/v1"
    api_key: "${YOUR_CUSTOM_API_KEY}"
```

Add to `.env`:
```bash
YOUR_CUSTOM_API_KEY=your-key-here
```

### Disabling Specific MCP Tools

Edit `.claude/ukit/mcp/delegator/config.yaml`:
```yaml
routing:
  # Disable plan delegation (Claude will plan instead)
  # plan: "glm"

  # Disable code review delegation
  # review_code: "gpt52"
```

Restart Claude Code to apply changes.

### Adjusting Rate Limits

Edit `.claude/ukit/mcp/delegator/config.yaml`:
```yaml
safety:
  rate_limit_per_minute: 20  # Increase from default 10
```

---

## Post-Installation Checklist

After successful installation:

**Core Setup**:
- [ ] Dependencies installed (`yarn install`)
- [ ] UKit workspace installed (`ukit install`)
- [ ] Project files present (`.claude/`, `.antigravity/`, `ukit/`, `docs/`)
- [ ] Tests pass (`yarn test`)

**Claude Code**:
- [ ] Extension installed
- [ ] Can run `/ukit` commands
- [ ] Project documentation accessible

**MCP (Optional)**:
- [ ] Setup script completed
- [ ] API keys configured
- [ ] `mcpServers` added to `.claude/settings.local.json`
- [ ] `mcp_health()` shows all models OK
- [ ] Claude using MCP tools (check with a test task)

**Verification**:
- [ ] Read `docs/UKIT_USAGE_GUIDE.md` for examples
- [ ] Try a simple task: "Add a hello world endpoint"
- [ ] Try SQL task: "Create a simple SELECT query"
- [ ] Everything working as expected

---

## Quick Reference

```bash
# Installation
git clone <repo> && cd <project>
yarn install
ukit install
yarn test

# MCP Setup (optional)
./.claude/ukit/scripts/setup-mcp.sh
# Edit .claude/ukit/.env with API keys
# Add mcpServers to .claude/settings.local.json

# Update
git pull
yarn install
yarn migrate

# Remove MCP
rm -rf .claude/ukit/mcp/ && edit .claude/ukit/.env and .claude/settings.local.json

# Remove Project
dropdb <dbname>
cd .. && rm -rf <project>
```

---

## Next Steps

1. **Explore Features**: Try examples from `docs/UKIT_USAGE_GUIDE.md`
2. **Learn Patterns**: Read `.claude/skills/` for project conventions
3. **Start Coding**: Use `/ukit` for your first feature
4. **Monitor MCP**: Check token savings (if using MCP)
5. **Document**: Add your own learnings to team docs

Happy coding! 🚀
