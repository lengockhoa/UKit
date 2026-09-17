#!/bin/bash
# PostToolUse hook: compress noisy Bash output into a compact runtime summary.

if [ -n "${CLAUDE_PROJECT_DIR}" ] && [ -d "${CLAUDE_PROJECT_DIR}" ]; then
  cd "${CLAUDE_PROJECT_DIR}"
fi

HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"
SCRIPT_PATH="$HOOK_DIR/../ukit/runtime/output-compression.mjs"

if [ -f "$SCRIPT_PATH" ]; then
  # shellcheck source=/dev/null
  source "$HOOK_DIR/../ukit/runtime/hook-input.sh"
  trap ukit_cleanup_hook_input EXIT
  # Bounded stdin (H01): compressed tool output can be large, so the staged
  # file is the transport and the shell var only mirrors the capped payload.
  ukit_stage_hook_input 33554432 temp-file || exit 0
  INPUT="$(cat "$UKIT_INPUT_FILE")"
  printf '%s' "$INPUT" | UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-8000}" node "$SCRIPT_PATH"
  exit $?
fi

exit 0
