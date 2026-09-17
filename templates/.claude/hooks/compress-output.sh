#!/bin/bash
# PostToolUse hook: compress noisy Bash output into a compact runtime summary.

if [ -n "${CLAUDE_PROJECT_DIR}" ] && [ -d "${CLAUDE_PROJECT_DIR}" ]; then
  cd "${CLAUDE_PROJECT_DIR}"
fi

HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"
SCRIPT_PATH="$HOOK_DIR/../ukit/runtime/output-compression.mjs"

if [ -f "$SCRIPT_PATH" ]; then
  # shellcheck source=/dev/null
  if source "$HOOK_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
  # TASK-019: arm advisory latency telemetry; the finish row is written by the
  # shared cleanup path before the staged payload is removed. A missing
  # runtime (pre-install tree) simply leaves telemetry off.
  source "$HOOK_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
    trap ukit_cleanup_hook_input EXIT
    # Bounded stdin (H01): compressed tool output can be large, so the staged
    # file is the transport and the shell var only mirrors the capped payload.
    ukit_stage_hook_input 33554432 temp-file || exit 0
  else
    # Runtime helper missing (pre-install tree): bounded inline staging keeps the
    # wrapper's own fail-loud/advisory behavior below alive.
    UKIT_INPUT_FILE="$(mktemp "${TMPDIR:-/tmp}/ukit-hook-in.XXXXXX")"
    head -c 33554433 > "$UKIT_INPUT_FILE" 2>/dev/null
    cat >/dev/null 2>&1
    truncate -s 33554432 "$UKIT_INPUT_FILE" 2>/dev/null
    trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
  fi
  INPUT="$(cat "$UKIT_INPUT_FILE")"
  printf '%s' "$INPUT" | UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-8000}" node "$SCRIPT_PATH"
  exit $?
fi

exit 0
