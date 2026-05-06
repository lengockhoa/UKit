#!/bin/bash
# PreToolUse hook: prevent stale/ambiguous risky Edit specs and whole-file risky Write.
# Matched on: Edit|Write

INPUT=$(cat)
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$(pwd)}"
SCRIPT="$PROJECT_ROOT/.claude/ukit/index/stale-spec-check.mjs"

if [ ! -f "$SCRIPT" ]; then
  exit 0
fi

printf '%s' "$INPUT" | node "$SCRIPT"
