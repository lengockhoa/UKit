#!/bin/bash
# Stop hook: the ONE Stop delegate (TASK-025). Blocks premature terminal stops while
# routed completion evidence is missing, and — via stop-coordinator.mjs — merges the
# task watchdog's budget policy into the same single decision (PLAN §2 H17: both hooks
# used to block Stop independently).
#
# This script is a thin delegate: it stages the hook payload, hands it to
# .claude/ukit/runtime/stop-coordinator.mjs once, and passes the single decision
# through. Failure posture:
#   - coordinator script missing (pre-install tree) → loud advisory release ("ukit install")
#   - coordinator crashed (non-zero exit)           → fail-closed BLOCK with a fixed,
#                                                     redacted infrastructure reason;
#                                                     a crashed gate must not silently
#                                                     release the stop.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
if source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
# TASK-019: arm advisory latency telemetry; the finish row is written by the
# shared cleanup path before the staged payload is removed. A missing
# runtime (pre-install tree) simply leaves telemetry off.
source "$SCRIPT_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
  trap ukit_cleanup_hook_input EXIT
  # Bounded stdin (H01): stage before anything reads it; the shell var is capped.
  ukit_stage_hook_input 2097152 truncate
  __ukit_main_stage_rc=$?
  if [ "$__ukit_main_stage_rc" -ne 0 ]; then
    # Infra failure during staging (mktemp/truncate): payload was never
    # inspected — announce the degrade (SPEC §8), never a silent pass.
    ukit_emit_input_degraded advisory "stop gate"
  fi
# BUG-C21-01: a truncated/stalled staged payload must be announced (SPEC §8), never silently passed.
ukit_input_degraded && ukit_emit_input_degraded advisory "stop gate"
else
  # wrapper's own fail-loud behavior below alive.
  # Runtime helper missing (pre-install tree): the SAME bounded staging,
  # inline - `cat >/dev/null` used to block forever on a producer that never
  # closes the pipe (R4.5). Read cap+1 in the background, bound the wait.
  UKIT_INPUT_FILE="$(mktemp "${TMPDIR:-/tmp}/ukit-hook-in.XXXXXX")"
  if [ -e /dev/fd/0 ]; then
    exec 8<&0
    head -c 2097153 <&8 > "$UKIT_INPUT_FILE" 2>/dev/null &
  else
    head -c 2097153 > "$UKIT_INPUT_FILE" 2>/dev/null &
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
  if [ "$__ukit_stage_rc" -ne 0 ] || [ "$__ukit_size" -gt 2097152 ]; then
    # BUG-C21-01 fallback parity (SPEC §8): a truncated/stalled staged payload
    # must be announced, never silently acted on — same shape as the helper
    # path's ukit_emit_input_degraded.
    rm -f "$UKIT_INPUT_FILE"
    UKIT_INPUT_FILE=""
    printf '%s\n' '{"systemMessage":"UKit stop gate: tool-call payload was truncated or stalled during stdin staging; skipped this pass rather than act on incomplete input."}'
    exit 0
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi
INPUT="$(cat "$UKIT_INPUT_FILE")"
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
SCRIPT="$PROJECT_ROOT/.claude/ukit/runtime/stop-coordinator.mjs"

if [ ! -f "$SCRIPT" ]; then
  printf '%s\n' '{"systemMessage":"UKit stop coordinator: runtime script missing — run: ukit install"}'
  exit 0
fi

# BUG-C23-06: bound the coordinator spawn. The coordinator's own unref'd deadline
# cannot fire while its event loop is parked in sync fs on a stalled mount, so the
# shell used to wait until the host's 8s SIGKILL — a silent release window for a
# fail-closed gate. Run the spawn in the background with a background killer at
# (coordinator deadline + margin); a forced kill lands on the existing crash-streak
# path (non-zero STATUS) so the outcome is announced, never silently released.
__ukit_coord_out="$(mktemp "${TMPDIR:-/tmp}/ukit-coord-out.XXXXXX")"
__ukit_coord_err="$(mktemp "${TMPDIR:-/tmp}/ukit-coord-err.XXXXXX" 2>/dev/null)" || __ukit_coord_err=/dev/null
__ukit_coord_t0=$SECONDS
printf '%s' "$INPUT" | UKIT_HARNESS="${UKIT_HARNESS:-claude-code}" UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-3000}" node "$SCRIPT" --evaluate-stop > "$__ukit_coord_out" 2>"$__ukit_coord_err" &
__ukit_coord_pid=$!
__ukit_coord_ms="${UKIT_HOOK_DEADLINE_MS:-3000}"
case "$__ukit_coord_ms" in ''|*[!0-9]*) __ukit_coord_ms=3000 ;; esac
__ukit_coord_ms=$((__ukit_coord_ms + 1500))
printf -v __ukit_coord_s '%d.%03d' $((__ukit_coord_ms / 1000)) $((__ukit_coord_ms % 1000))
( sleep "$__ukit_coord_s" 2>/dev/null; kill -9 "$__ukit_coord_pid" 2>/dev/null ) <&- >/dev/null 2>&1 &
__ukit_killer_pid=$!
wait "$__ukit_coord_pid" 2>/dev/null
STATUS=$?
kill "$__ukit_killer_pid" 2>/dev/null
wait "$__ukit_killer_pid" 2>/dev/null
OUTPUT="$(cat "$__ukit_coord_out" 2>/dev/null)"
rm -f "$__ukit_coord_out"
# Bounded diagnostic for a crashed coordinator (status>128 = killed by signal N-128, e.g. 137 = the deadline killer's SIGKILL).
# Written to a private cache file only; never part of the decision text (the reason stays fixed and redacted).
if [ "$STATUS" -ne 0 ]; then
  mkdir -p "$PROJECT_ROOT/.ukit/storage/cache" 2>/dev/null
  { printf 'status=%s elapsed_s=%s deadline_ms=%s\n' "$STATUS" "$((SECONDS - __ukit_coord_t0))" "${__ukit_coord_ms}"; head -c 400 "$__ukit_coord_err" 2>/dev/null; printf '\n'; } > "$PROJECT_ROOT/.ukit/storage/cache/completion-gate-crash.last" 2>/dev/null
fi
[ "$__ukit_coord_err" = /dev/null ] || rm -f "$__ukit_coord_err"

if [ "$STATUS" -ne 0 ]; then
  # BUG-C22-05: a PERSISTENT coordinator crash must not block every Stop forever.
  # Byte-append one marker per crash; a clean run deletes the file, so the count
  # is consecutive crashes, not lifetime crashes. File-based (no node) so the
  # breaker still works when node itself is what is crashing.
  CRASH_FILE="$PROJECT_ROOT/.ukit/storage/cache/completion-gate-crash.streak"
  mkdir -p "$(dirname "$CRASH_FILE")" 2>/dev/null
  printf '.' >> "$CRASH_FILE" 2>/dev/null
  STREAK="$(wc -c < "$CRASH_FILE" 2>/dev/null | tr -d '[:space:]')"
  case "$STREAK" in ''|*[!0-9]*) STREAK=1 ;; esac
  MAX_STREAK="$(sed -n 's/.*"stopGateMaxCrashStreaks"[[:space:]]*:[[:space:]]*\([0-9][0-9]*\).*/\1/p' "$PROJECT_ROOT/.ukit/storage/config.json" 2>/dev/null | head -1)"
  case "$MAX_STREAK" in ''|*[!0-9]*) MAX_STREAK=3 ;; esac
  if [ "$STREAK" -gt "$MAX_STREAK" ]; then
    # Loud release after the cap: the gate is broken, not the work — say so,
    # name remediation, and let the session end instead of looping forever.
    rm -f "$CRASH_FILE" 2>/dev/null
    printf '%s\n' '{"systemMessage":"UKit stop coordinator released this stop after '"$MAX_STREAK"' consecutive infrastructure failures (the coordinator crashed every Stop — gate fail-closed cap reached). The completion gate is DOWN, not your work: run `ukit install` to repair, then re-send the task in a new message if the run must continue."}'
    exit 0
  fi
  # TASK-025: the Stop coordinator is the fail-closed blocker — a crash must not
  # release the stop. The reason is a fixed redacted string: crash detail (already
  # written to stderr by the coordinator) never leaks into the decision.
  printf '%s\n' '{"decision":"block","reason":"UKit stop coordinator: infrastructure failure while evaluating this stop — the stop is blocked fail-closed (crash streak '"$STREAK"'/'"$MAX_STREAK"'; details withheld). Run: ukit install, then re-send the task in a new message."}'
  exit 0
fi

# A clean coordinator run resets the consecutive-crash streak.
rm -f "$PROJECT_ROOT/.ukit/storage/cache/completion-gate-crash.streak" 2>/dev/null

if [ -n "$OUTPUT" ]; then
  printf '%s\n' "$OUTPUT"
fi
