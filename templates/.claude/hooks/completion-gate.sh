#!/bin/bash
# Stop hook: block premature terminal stops while routed completion evidence is missing.
# ADVISORY ONLY — always exit 0. A missing or failing runtime must be loud, not a silent pass.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh"
trap ukit_cleanup_hook_input EXIT
# Bounded stdin (H01): stage before anything reads it; the shell var is capped.
ukit_stage_hook_input 2097152 truncate || exit 0
INPUT="$(cat "$UKIT_INPUT_FILE")"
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
