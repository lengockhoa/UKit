#!/bin/bash
# PostToolUse hook: verify risky Edit|Write delta after rollback bytes exist.
# Matched on: Edit|Write

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh"
trap ukit_cleanup_hook_input EXIT
# Bounded stdin (H01): stage before anything reads it; the shell var is capped.
ukit_stage_hook_input 2097152 truncate || exit 0
INPUT="$(cat "$UKIT_INPUT_FILE")"
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$(pwd)}"
SCRIPT="$PROJECT_ROOT/.claude/ukit/index/post-edit-verify.mjs"

if [ ! -f "$SCRIPT" ]; then
  exit 0
fi

printf '%s' "$INPUT" | UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-3000}" node "$SCRIPT"
