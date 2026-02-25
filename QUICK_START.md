# UKit Quick Start Guide
## Step-by-Step for Complete Beginners

This guide shows you exactly how to install, update, and remove UKit.

---

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Installing UKit (First Time)](#installing-ukit-first-time)
3. [Using UKit in Your Project](#using-ukit-in-your-project)
4. [Updating UKit](#updating-ukit)
5. [Removing UKit](#removing-ukit)
6. [Troubleshooting](#troubleshooting)

---

## Prerequisites

Before you start, make sure you have:

✅ **Node.js 20 or higher** installed
```bash
node --version
# Should show v20.x.x or higher
```

✅ **yarn** package manager
```bash
yarn --version
# Should show 1.22.x or higher
```

✅ **Terminal** (Command Prompt on Windows, Terminal on Mac/Linux)

---

## Installing UKit (First Time)

### Option A: Install from npm (When Published)

```bash
# Step 1: Install UKit globally
yarn global add @ukit/cli

# Step 2: Verify installation
ukit help
```

### Option B: Install from Source (For Development/Testing)

**Step 1: Download UKit**
```bash
# Clone or download UKit
git clone https://github.com/your-org/ukit.git
cd ukit
```

**Step 2: Install Dependencies**
```bash
yarn install
```

**Step 3: Link UKit Globally**
```bash
# This makes 'ukit' command available everywhere
yarn link
```

**Step 4: Verify It Works**
```bash
# Try running UKit
ukit help

# Expected output:
# [UKit] Available commands:
#   ukit install
#   ukit diff
#   ukit doctor
#   ukit restore
#   ukit uninstall
```

---

## Using UKit in Your Project

### Step 1: Go to Your Project

```bash
# Navigate to your project directory
cd /path/to/your/project

# Example:
cd ~/Projects/my-awesome-app
```

### Step 2: Run UKit Install

```bash
ukit install
```

**What happens:**
```
[UKit] Install completed.
[UKit] Project: my-awesome-app
[UKit] Manifest: ukit-full-platform (v1)
[UKit] Detected packs: core
[UKit] Summary: create=92, update=0, unchanged=0, skip=0
```

### Step 3: Check What Was Installed

```bash
# You should now see these new directories:
ls -la

# New directories and files:
# .claude/          - Claude Code configuration (canonical)
# .agents/          - Codex adapter (skills symlink)
# .kilocode/        - Kilo Code adapter (skills symlink + rules)
# .antigravity/     - Antigravity adapter (skills symlink + rules)
# .codex/           - Codex project config
# ukit/mcp/         - Multi-model delegation (optional)
# ukit/scripts/     - Setup scripts
# docs/             - Documentation
# .gitignore        - Git ignore patterns
# CLAUDE.md         - Claude Code instructions
# AGENTS.md         - Cross-tool instructions (Codex, Kilo, Antigravity)
```

### Step 4: Set Up MCP (Optional - For Token Savings)

**Only do this if you want multi-model delegation!**

```bash
# Run automated setup
./ukit/scripts/setup-mcp.sh

# If you get "Permission denied", run:
# chmod +x ukit/scripts/setup-mcp.sh
# Then try again

# Follow the prompts:
# [1/5] Checking Python... ✓
# [2/5] Setting up virtual environment... ✓
# [3/5] Checking environment configuration... ⚠
# [4/5] Testing server configuration... ✓
# [5/5] Checking Claude Code integration... ⚠ MANUAL STEP REQUIRED
```

**Manual Steps for MCP:**

1. **Copy and edit .env file:**
```bash
cp ukit/.env.example ukit/.env
nano ukit/.env  # or use your preferred editor
```

Add your API keys:
```
OPENAI_API_KEY=your-actual-api-key-here
OPENAI_BASE_URL=https://openai.unicjsc.com/v1
GLM_API_KEY=your-actual-api-key-here
GLM_BASE_URL=https://openai.unicjsc.com/v1
```

2. **Edit `.claude/settings.local.json`:**

Add this section:
```json
{
  "mcpServers": {
    "delegator": {
      "command": "./ukit/mcp/.venv/bin/python",
      "args": ["./ukit/mcp/delegator/server.py"]
    }
  }
}
```

3. **Restart Claude Code**

4. **Test MCP works:**

Open Claude Code and type:
```
mcp_health()
```

Expected response:
```
MCP Health Status:
  gpt52: ✓ (250ms)
  codex: ✓ (180ms)
  glm: ✓ (120ms)

All models operational.
```

---

## Updating UKit

When UKit releases a new version with new features:

### Step 1: Update UKit CLI

**If installed from npm:**
```bash
yarn global upgrade @ukit/cli
```

**If installed from source:**
```bash
# Go to UKit source directory
cd /path/to/ukit

# Pull latest changes
git pull

# Update link
yarn link
```

### Step 2: Preview What Will Change

```bash
# Go to your project
cd /path/to/your/project

# See what will be updated
ukit diff

# Output shows:
# Created: 46 files (new MCP files)
# Updated: 2 files (CLAUDE.md, .gitignore)
# Unchanged: 46 files
```

### Step 3: Apply Updates

```bash
ukit install

# UKit will:
# 1. Create backups of changed files
# 2. Update with new templates
# 3. Show you what changed
```

### Step 4: Check Backups (If Needed)

```bash
# Backups are stored here:
ls ukit/.ukit/backups/

# Each backup has a timestamp
# Example: 20260216_143000/
```

### Step 5: Restore If Needed

```bash
# See available backups
ukit restore

# Restore specific backup
ukit restore 20260216_143000

# Restore latest backup
ukit restore latest
```

---

## Removing UKit

### Option 1: Remove Everything (Clean Uninstall)

```bash
# Go to your project
cd /path/to/your/project

# Run uninstall
ukit uninstall

# Confirm when prompted
# UKit will remove:
# - .claude/
# - .agents/, .kilocode/, .antigravity/, .codex/
# - ukit/mcp/
# - ukit/scripts/
# - docs/ (UKit-created files)
# - CLAUDE.md
# - AGENTS.md
```

### Option 2: Remove Only MCP (Keep UKit)

```bash
# Manually remove MCP files
rm -rf mcp/
rm -f .env

# Edit .claude/settings.local.json
# Remove the "mcpServers" section

# Your project continues working with Claude
# Just without multi-model delegation
```

### Option 3: Keep Files, Remove UKit CLI

```bash
# Uninstall UKit CLI globally
yarn global remove @ukit/cli

# Your project files stay intact
# You just can't run 'ukit' commands anymore
```

---

## Troubleshooting

### Problem: "ukit: command not found"

**Solution:**
```bash
# Check if UKit is installed
yarn global list | grep ukit

# If not found, install it
yarn global add @ukit/cli

# Or link from source
cd /path/to/ukit
yarn link
```

---

### Problem: "Nothing changes when I run ukit install"

**Solution:**
```bash
# Check current version
ukit help

# Update UKit
yarn global upgrade @ukit/cli

# Or from source:
cd /path/to/ukit
git pull
yarn link

# Try again
cd /path/to/your/project
ukit install
```

---

### Problem: "setup-mcp.sh: Permission denied"

**Solution:**
```bash
# Make script executable
chmod +x ukit/scripts/setup-mcp.sh

# Run again
./ukit/scripts/setup-mcp.sh
```

**Why this happens:**
The script file wasn't copied with executable permissions. The `chmod +x` command fixes this.

---

### Problem: "Python 3 not found" (when setting up MCP)

**Solution:**

**On Mac:**
```bash
brew install python@3.11
```

**On Ubuntu/Debian:**
```bash
sudo apt install python3.11 python3.11-venv
```

**On Windows:**
Download from https://www.python.org/downloads/

---

### Problem: "MCP tools not appearing in Claude Code"

**Checklist:**
1. ✅ `.env` file has valid API keys
2. ✅ `.claude/settings.local.json` has `mcpServers` section
3. ✅ Claude Code restarted after changes
4. ✅ `python mcp/delegator/tests/test_mcp_server.py` passes all tests

**Test manually:**
```bash
# Run MCP server directly
ukit/mcp/.venv/bin/python mcp/delegator/server.py

# Should start without errors
```

---

### Problem: "How do I know if MCP is working?"

**Test in Claude Code:**
```
1. Open Claude Code
2. Type: mcp_health()
3. You should see all models reporting OK
```

---

## Common Workflows

### 1. New Project Setup (With MCP)

```bash
# Create new project
mkdir my-new-project
cd my-new-project
git init

# Install UKit
ukit install

# Set up MCP
./ukit/scripts/setup-mcp.sh
cp .env.example .env
# Edit .env with API keys

# Edit .claude/settings.local.json
# Add mcpServers section

# Test
python mcp/delegator/tests/test_mcp_server.py

# Start coding with Claude Code!
```

### 2. Existing Project (Add UKit)

```bash
# Go to existing project
cd /path/to/existing/project

# Install UKit
ukit install

# UKit will:
# - Detect existing .claude/ if any
# - Create backups before changing files
# - Add new templates

# Review changes
git status
git diff
```

### 3. Update Existing UKit Installation

```bash
# Update UKit CLI
yarn global upgrade @ukit/cli

# Go to project
cd /path/to/project

# Preview changes
ukit diff

# Apply updates
ukit install

# Review changes
git status
```

---

## Quick Reference

### Essential Commands

```bash
# Install/update UKit in current project
ukit install

# Preview what will change
ukit diff

# Check project health
ukit doctor

# Restore from backup
ukit restore

# Remove UKit from project
ukit uninstall
```

### File Locations

```
your-project/
├── .claude/              # Claude Code config (canonical)
│   ├── commands/         # Custom slash commands
│   ├── skills/           # Skills and patterns (single source of truth)
│   ├── agents/           # Task agents
│   └── hooks/            # Execution hooks
├── .agents/              # Codex adapter
│   └── skills → ../.claude/skills  # Symlink
├── .kilocode/            # Kilo Code adapter
│   ├── skills → ../.claude/skills  # Symlink
│   ├── rules/            # Kilo-specific rules
│   └── mcp.json          # Kilo MCP config
├── .antigravity/         # Antigravity adapter
│   ├── skills → ../.claude/skills  # Symlink
│   └── rules/            # Antigravity-specific rules
├── .codex/               # Codex settings (gitignored)
├── ukit/                 # UKit internals
│   ├── .ukit/            # Metadata, backups, history
│   ├── mcp/              # MCP server (optional)
│   └── scripts/          # Setup scripts
├── docs/                 # Documentation
│   ├── PROJECT.md        # Project info
│   ├── MEMORY.md         # Session memory
│   └── WORKLOG.md        # Work log
├── .gitignore            # Git ignore patterns
├── CLAUDE.md             # Claude Code instructions
└── AGENTS.md             # Cross-tool instructions
```

---

## Getting Help

1. **Read the docs** (installed in your project):
   - `ukit/docs/INSTALL.md` - Detailed installation
   - `ukit/docs/UKIT_USAGE_GUIDE.md` - Real-world examples

2. **Check UKit help**:
   ```bash
   ukit help
   ```

3. **Test MCP**:
   ```bash
   python mcp/delegator/tests/test_mcp_server.py
   ```

4. **Ask Claude Code**:
   ```
   @ukit/docs/INSTALL.md

   I'm having trouble with [your issue]
   ```

---

## What's Next?

After installing UKit:

1. **Explore Skills**: Check `.claude/skills/` for available patterns
2. **Try Examples**: Follow examples in `ukit/docs/UKIT_USAGE_GUIDE.md`
3. **Start Coding**: Use `/ukit` command in Claude Code
4. **Monitor Savings**: If using MCP, watch token savings in action

Happy coding! 🚀
