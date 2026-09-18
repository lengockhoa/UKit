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
    ukit_stage_hook_input 33554432 temp-file
    __ukit_main_stage_rc=$?
    if [ "$__ukit_main_stage_rc" -ne 0 ]; then
      # Infra failure during staging (mktemp/truncate): payload was never
      # inspected — announce the degrade (SPEC §8), never a silent pass.
      ukit_emit_input_degraded advisory "output compression"
    fi
    # BUG-C21-01: a truncated/stalled staged payload must be announced (SPEC §8), never silently passed.
    ukit_input_degraded && ukit_emit_input_degraded advisory "output compression"
  else
      # Runtime helper missing (pre-install tree): the SAME bounded staging,
  # inline — `cat >/dev/null` used to block forever on a producer that never
  # closes the pipe (R4.5). Read cap+1 in the background, bound the wait.
  UKIT_INPUT_FILE="$(mktemp "${TMPDIR:-/tmp}/ukit-hook-in.XXXXXX")"
  if [ -e /dev/fd/0 ]; then
    exec 8<&0
    head -c 33554433 <&8 > "$UKIT_INPUT_FILE" 2>/dev/null &
  else
    head -c 33554433 > "$UKIT_INPUT_FILE" 2>/dev/null &
  fi
  __ukit_reader=$!
  __ukit_stage_ms="${UKIT_HOOK_STAGE_MS:-2000}"
  case "$__ukit_stage_ms" in
    ''|*[!0-9]*) __ukit_stage_ms=2000 ;;
  esac
  [ "$__ukit_stage_ms" -gt 0 ] 2>/dev/null || __ukit_stage_ms=2000
  printf -v __ukit_stage_s '%d.%03d' $((__ukit_stage_ms / 1000)) $((__ukit_stage_ms % 1000))
  ( sleep "$__ukit_stage_s" 2>/dev/null; kill -9 "$__ukit_reader" 2>/dev/null ) <&- >/dev/null 2>&1 &
  __ukit_waiter=$!
  wait "$__ukit_reader" 2>/dev/null
  __ukit_stage_rc=$?
  kill "$__ukit_waiter" 2>/dev/null
  wait "$__ukit_waiter" 2>/dev/null
  exec 8<&-
  __ukit_size="$(wc -c < "$UKIT_INPUT_FILE" 2>/dev/null | tr -d '[:space:]')"
  if [ "$__ukit_stage_rc" -ne 0 ] || [ "$__ukit_size" -gt 33554432 ]; then
    # Unstaged or oversized: the hook cannot inspect this payload — announce
    # the degrade (SPEC §8) instead of silently compressing an empty or
    # truncated input (SUS-02 / BUG-C21-01 fallback parity).
    rm -f "$UKIT_INPUT_FILE"
    UKIT_INPUT_FILE=""
    printf '%s\n' '{"systemMessage":"UKit output compression: tool-call payload was truncated or stalled during stdin staging; skipped this pass rather than act on incomplete input."}'
    exit 0
  else
    trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
  fi
  fi
  INPUT="$(cat "$UKIT_INPUT_FILE")"
  printf '%s' "$INPUT" | UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-8000}" node "$SCRIPT_PATH"
  exit $?
fi

exit 0
