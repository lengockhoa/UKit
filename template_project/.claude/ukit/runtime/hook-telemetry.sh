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
# O1 (TASK-008): hooks that never stage stdin (the gate-first fast paths wired
# in TASK-009) have no payload mtime to measure from. They call
# ukit_hook_telemetry_arm instead, which creates the same kind of start marker
# without adding a node spawn to the hot path — and trap
# ukit_hook_telemetry_finish on EXIT themselves.
#
# BUG-3 (TASK-003): inside hook-chain-runner.mjs the runner is the single
# telemetry owner — it times every step and writes the hook-latency row itself.
# It exports UKIT_HOOK_TELEMETRY_BY_RUNNER=1 to each child; when that marker is
# 1 this file stays unarmed (UKIT_TEL_ARMED=0) and arm/finish return at once —
# no mktemp, no node, no sleep watchdog. Direct invocations (Codex direct hooks,
# debug runs) carry no marker and behave exactly as before.
#
# Missing runtime (pre-install tree) simply leaves telemetry off: wrappers
# source this file with `|| true` and the armed flag stays unset.

if [ "${UKIT_HOOK_TELEMETRY_BY_RUNNER:-}" = "1" ]; then
  UKIT_TEL_ARMED=0
else
  UKIT_TEL_ARMED=1
fi
UKIT_TEL_HOOK="$(basename "${BASH_SOURCE[1]:-$0}")"
UKIT_TEL_RUNTIME_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UKIT_TEL_START_FILE=""
UKIT_TEL_START_MS=""

# Epoch milliseconds from a file's mtime, or empty when this host's stat cannot
# express sub-second precision. GNU coreutils is probed first: it rejects the
# BSD format string outright, while BSD stat would read a GNU format string as
# a list of directives and print something plausible-but-wrong.
ukit_tel_file_ms() {
  local raw seconds frac
  raw="$(/usr/bin/stat -c '%.3Y' "$1" 2>/dev/null)" || raw=""
  case "$raw" in
    ''|*[!0-9.]*) raw="$(/usr/bin/stat -f '%Fm' "$1" 2>/dev/null)" || raw="" ;;
  esac
  case "$raw" in
    *.*) seconds="${raw%%.*}"; frac="${raw#*.}" ;;
    *) seconds="$raw"; frac="" ;;
  esac
  # Unknown stays unknown: an unparseable mtime yields empty, never a bogus 0.
  case "$seconds" in
    ''|*[!0-9]*) return 0 ;;
  esac
  frac="${frac}000"
  printf '%s' "$(( seconds * 1000 + 10#${frac:0:3} ))"
}

# No-staging arm path. A marker file whose mtime is the start reference costs
# one mktemp; a `node -e` clock read would cost ~30ms to measure milliseconds.
# Always returns 0 — an unarmed hook must behave exactly like an unmeasured one.
ukit_hook_telemetry_arm() {
  [ "${UKIT_TEL_ARMED:-}" = "1" ] || return 0
  UKIT_TEL_START_FILE="$(mktemp "${TMPDIR:-/tmp}/ukit-tel-start.XXXXXX" 2>/dev/null)" || {
    UKIT_TEL_START_FILE=""
    return 0
  }
  UKIT_TEL_START_MS="$(ukit_tel_file_ms "$UKIT_TEL_START_FILE")"
  return 0
}

ukit_hook_telemetry_finish() {
  # The hook's exit status arrives via UKIT_TEL_RC (ukit_cleanup_hook_input
  # captured it before its own conditionals could reset $?); $? is only the
  # fallback for direct debug invocation.
  local rc="${UKIT_TEL_RC:-$?}"
  [ "${UKIT_TEL_ARMED:-}" = "1" ] || return 0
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
  UKIT_TEL_START_MS="${UKIT_TEL_START_MS:-}" \
  UKIT_TEL_START_FILE="${UKIT_TEL_START_FILE:-}" \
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
  # The marker existed only to be stat'd by the child above; dropping it here
  # keeps a long session from accumulating one temp file per hooked event.
  if [ -n "${UKIT_TEL_START_FILE:-}" ]; then
    rm -f "$UKIT_TEL_START_FILE" 2>/dev/null || true
    UKIT_TEL_START_FILE=""
  fi
  return 0
}
