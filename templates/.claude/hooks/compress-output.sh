#!/bin/bash
# PostToolUse hook: compress noisy Bash output into a compact runtime summary.

if [ -n "${CLAUDE_PROJECT_DIR}" ] && [ -d "${CLAUDE_PROJECT_DIR}" ]; then
  cd "${CLAUDE_PROJECT_DIR}"
fi

HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"
SCRIPT_PATH="$HOOK_DIR/../ukit/runtime/output-compression.mjs"

if [ -f "$SCRIPT_PATH" ]; then
  INPUT="$(cat)"
  printf '%s' "$INPUT" | UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-8000}" node "$SCRIPT_PATH"
  exit $?
fi

exit 0
