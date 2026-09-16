#!/bin/bash
# PostToolUse hook: verify risky Edit|Write delta after rollback bytes exist.
# Matched on: Edit|Write

INPUT=$(cat)
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$(pwd)}"
SCRIPT="$PROJECT_ROOT/.claude/ukit/index/post-edit-verify.mjs"

if [ ! -f "$SCRIPT" ]; then
  exit 0
fi

printf '%s' "$INPUT" | UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-3000}" node "$SCRIPT"
