# hook-telemetry.sh — advisory direct-hook latency telemetry (TASK-019).
#
# Sourced by hook wrappers right after hook-input.sh, INSIDE the successful
# source branch. Arming is free: no clock is read here — the staged payload
# file's mtime is the envelope start marker, and hook-telemetry.mjs derives
# elapsedMs from it at finish time.
#
# The finish marker flows through the shared runner exit path: hook-input.sh's
# ukit_cleanup_hook_input (already the single EXIT trap target in every
# wrapper) calls ukit_hook_telemetry_finish BEFORE deleting the staged
# payload. Finish spawns at most one bounded node process, discards all output,
# and never changes the hook's exit status or verdict.
#
# Missing runtime (pre-install tree) simply leaves telemetry off: wrappers
# source this file with `|| true` and the armed flag stays unset.

UKIT_TEL_ARMED=1
UKIT_TEL_HOOK="$(basename "${BASH_SOURCE[1]:-$0}")"
UKIT_TEL_RUNTIME_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

ukit_hook_telemetry_finish() {
  # The hook's exit status arrives via UKIT_TEL_RC (ukit_cleanup_hook_input
  # captured it before its own conditionals could reset $?); $? is only the
  # fallback for direct debug invocation.
  local rc="${UKIT_TEL_RC:-$?}"
  command -v node >/dev/null 2>&1 || return 0
  # UKIT_INPUT_FILE is a plain shell variable (never exported), so the staged
  # payload path — and through it the envelope start mtime — is passed here
  # explicitly, exactly like the wrappers pass it to their own node heredocs.
  # The telemetry child is advisory and must never make the hook's EXIT trap
  # unbounded. Use a portable background watchdog rather than `timeout`, which
  # is not available on a stock macOS install. SIGKILL is intentional: the
  # child has no hook verdict to preserve, and a wedged filesystem call may not
  # yield to a graceful signal. The child only writes telemetry, so killing it
  # after the deadline loses at most this row.
  local timeout_ms timeout_s child watchdog
  timeout_ms="${UKIT_HOOK_TELEMETRY_TIMEOUT_MS:-250}"
  case "$timeout_ms" in
    ''|*[!0-9]*) timeout_ms=250 ;;
  esac
  [ "$timeout_ms" -gt 0 ] 2>/dev/null || timeout_ms=250
  [ "$timeout_ms" -le 1000 ] 2>/dev/null || timeout_ms=1000
  printf -v timeout_s '%d.%03d' $((timeout_ms / 1000)) $((timeout_ms % 1000))

  UKIT_TEL_RC="$rc" \
  UKIT_TEL_HOOK="$UKIT_TEL_HOOK" \
  UKIT_INPUT_FILE="${UKIT_INPUT_FILE:-}" \
  PROJECT_ROOT="${PROJECT_ROOT:-${CLAUDE_PROJECT_DIR:-}}" \
    node "$UKIT_TEL_RUNTIME_DIR/hook-telemetry.mjs" --finish </dev/null >/dev/null 2>&1 &
  child=$!
  (
    sleep "$timeout_s" 2>/dev/null
    kill -9 "$child" 2>/dev/null
  ) <&- >/dev/null 2>&1 &
  watchdog=$!
  if wait "$child" 2>/dev/null; then :; fi
  kill "$watchdog" 2>/dev/null || true
  if wait "$watchdog" 2>/dev/null; then :; fi
  return 0
}
