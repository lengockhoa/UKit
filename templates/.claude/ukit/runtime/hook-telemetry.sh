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
# payload. Finish spawns at most one short-lived node process, discards all
# output, and never changes the hook's exit status or verdict.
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
  UKIT_TEL_RC="$rc" \
  UKIT_TEL_HOOK="$UKIT_TEL_HOOK" \
  UKIT_INPUT_FILE="${UKIT_INPUT_FILE:-}" \
  PROJECT_ROOT="${PROJECT_ROOT:-${CLAUDE_PROJECT_DIR:-}}" \
    node "$UKIT_TEL_RUNTIME_DIR/hook-telemetry.mjs" --finish </dev/null >/dev/null 2>&1
  return 0
}
