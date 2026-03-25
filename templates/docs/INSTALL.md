# Installation Guide

Complete guide for installing, updating, and removing UKit from your project.

## Table of Contents

1. [Initial Installation](#initial-installation)
2. [Updating](#updating)
3. [Removing UKit](#removing-ukit)
4. [Troubleshooting](#troubleshooting)

---

## Initial Installation

> This guide covers **UKit CLI workspace setup** — installing `.claude/`, `.antigravity/`, and `docs/` into your project. It does not cover your application runtime (database, server, `.env`).

### Prerequisites

- **Node.js** 20+
- **Git**
- **Claude Code** (VS Code extension, recommended)

### Step 1: Install UKit CLI

```bash
npm install -g @ukit/cli
```

### Step 2: Install UKit into Your Project

```bash
# Run from your project root
ukit install
```

This creates/updates the UKit workspace structure: `.claude/`, `.antigravity/`, `.codex/`, and `docs/`.

**Options:**

```bash
# Select specific adapters
ukit install --tools=claude,codex

# Preview without writing
ukit diff
```

### Step 3: Fill in Docs Baseline

UKit creates three doc files that you must fill in before first use:

- `docs/PROJECT.md` — Describe your project (stack, architecture, conventions)
- `docs/MEMORY.md` — Current state, recent decisions, active tasks
- `docs/WORKLOG.md` — Running log of significant work

Claude reads these files at session start. Without them, Claude has no project context.

### Step 4: Verify Setup

```bash
ukit doctor
```

All checks should show ✓. If any show ✗, follow the suggestion in the output.

### Step 5: Test in Claude Code

```
Open Claude Code in VS Code
Type a natural-language request (for example: "review this change" or "fix this bug")
Claude should route by intent without slash commands
```

---

## Updating

### Update UKit CLI

```bash
npm update -g @ukit/cli
```

### Re-apply Templates After CLI Update

```bash
# Preview what would change
ukit diff

# Apply changes (backs up modified files automatically)
ukit install
```

Before overwriting any existing file, UKit creates a timestamped backup in `.claude/ukit/.ukit/backups/`. You can always recover the previous version from there.

---

## Removing UKit

### Remove UKit Assets Only

```bash
ukit uninstall
```

This removes all UKit-managed files from your project. Your own code is untouched.

### Clean Reinstall

```bash
# Remove UKit state and backups
rm -rf .claude/ukit/.ukit/backups
rm -rf .claude/ukit/.ukit/history

# Reinstall from scratch
ukit install
```

---

## Troubleshooting

### `ukit` command not found

```bash
# Check if installed
npm list -g @ukit/cli

# Reinstall
npm install -g @ukit/cli
```

### Files not updating after `ukit install`

Files with `skip` strategy (like `docs/PROJECT.md`) are not overwritten once they exist — by design, to protect your content. To force update:

```bash
# Preview what would change
ukit diff

# If you want to reset a file, delete it first, then reinstall
rm docs/PROJECT.md
ukit install
```

### Git conflicts after update

```bash
# Stash your changes first
git stash

# Pull updates
git pull origin main

# Reapply your changes
git stash pop
```

### Doctor check fails

```bash
ukit doctor
```

Each failed check (✗) shows what is missing. Common fixes:
- **Manifest loaded ✗** → reinstall UKit CLI (`npm install -g @ukit/cli`)
- **docs/*.md ✗** → create and fill in the missing doc file
- **All providers configured ✗** → check that your AI tool API keys are configured

---

## Post-Installation Checklist

- [ ] `ukit install` ran successfully
- [ ] `ukit doctor` shows all ✓
- [ ] `docs/PROJECT.md` filled in with project description
- [ ] `docs/MEMORY.md` filled in with current state
- [ ] Claude Code extension installed and signed in
- [ ] Natural-language intent routing works in Claude Code

---

## Quick Reference

```bash
# Install
ukit install

# Install with specific adapters
ukit install --tools=claude,antigravity,codex

# Preview changes
ukit diff

# Health check
ukit doctor

# Remove UKit
ukit uninstall
```
