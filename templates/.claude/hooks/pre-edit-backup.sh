#!/bin/bash
# PreToolUse hook: create rollback bytes for risky Edit|Write operations.
# Matched on: Edit|Write

INPUT=$(cat)
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$(pwd)}"
SCRIPT="$PROJECT_ROOT/.claude/ukit/index/pre-edit-backup.mjs"

if [ ! -f "$SCRIPT" ]; then
  exit 0
fi

printf '%s' "$INPUT" | UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-3000}" node "$SCRIPT"
