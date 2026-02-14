---
name: format
description: This skill should be used when the user asks to "format code", "run formatter", "auto format files", "fix code style", or "format all changed files". Provides a reusable workflow to detect and run project formatter tools safely.
---

# Format Skill

Purpose:
Standardize a reliable, low-friction formatting workflow across projects.

## When to apply

Apply this skill when formatting is requested explicitly, or when style consistency is needed before review or delivery.

## Workflow

1. Detect formatter availability in this order:
   - local `node_modules/.bin/prettier`
   - global `prettier`
   - local `node_modules/.bin/biome`
   - global `biome`
2. If no formatter exists, suggest installing Prettier with Yarn:
   - `yarn add -D prettier`
3. Select scope based on user request:
   - changed files only (preferred)
   - specific path
   - entire repo
4. Run formatter with safe, explicit targets.
5. Report which files were formatted.

## Recommended commands

Format specific file:
- `prettier --write <file>`

Format changed files only (git-aware):
- `git diff --name-only --diff-filter=ACM`
- format only supported file extensions

Format entire repo (only when user asks):
- `prettier --write .`

## Guardrails

- Prefer changed-files scope over whole-repo formatting.
- Do not install dependencies automatically unless user asks.
- Do not format lockfiles or generated artifacts unless user explicitly requests.
- Keep formatting separate from behavior-changing edits.

## Integration with hooks

If `.claude/hooks/auto-format.sh` exists, mention that edits are already auto-formatted and run manual formatting only when broader scope is requested.
