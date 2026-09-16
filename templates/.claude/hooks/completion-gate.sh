#!/bin/bash
# Stop hook: block premature terminal stops while routed completion evidence is missing.
# ADVISORY ONLY — always exit 0. A missing or failing runtime must be loud, not a silent pass.

INPUT=$(cat)
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
SCRIPT="$PROJECT_ROOT/.claude/ukit/runtime/execution-ledger.mjs"

if [ ! -f "$SCRIPT" ]; then
  printf '%s\n' '{"systemMessage":"UKit completion gate: runtime script missing — run: ukit install"}'
  exit 0
fi

OUTPUT=$(printf '%s' "$INPUT" | UKIT_HARNESS=claude-code UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-3000}" node "$SCRIPT" --evaluate-stop)
STATUS=$?

if [ "$STATUS" -ne 0 ]; then
  printf '%s\n' '{"systemMessage":"UKit completion gate: runtime script failed — run: ukit install"}'
  exit 0
fi

if [ -n "$OUTPUT" ]; then
  printf '%s\n' "$OUTPUT"
fi
