#!/bin/bash
# Stop hook: block premature terminal stops while routed completion evidence is missing.

INPUT=$(cat)
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
SCRIPT="$PROJECT_ROOT/.claude/ukit/runtime/execution-ledger.mjs"

if [ ! -f "$SCRIPT" ]; then
  exit 0
fi

printf '%s' "$INPUT" | UKIT_HARNESS=claude-code node "$SCRIPT" --evaluate-stop
