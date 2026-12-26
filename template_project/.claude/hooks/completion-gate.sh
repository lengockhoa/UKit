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
  { kill "$__ukit_waiter"; wait "$__ukit_waiter"; } 2>/dev/null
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
printf '%s' "$INPUT" | UKIT_HARNESS="${UKIT_HARNESS:-claude-code}" UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-10000}" node "$SCRIPT" --evaluate-stop > "$__ukit_coord_out" 2>"$__ukit_coord_err" &
__ukit_coord_pid=$!
__ukit_coord_ms="${UKIT_HOOK_DEADLINE_MS:-10000}"
case "$__ukit_coord_ms" in ''|*[!0-9]*) __ukit_coord_ms=10000 ;; esac
__ukit_coord_ms=$((__ukit_coord_ms + 1500))
printf -v __ukit_coord_s '%d.%03d' $((__ukit_coord_ms / 1000)) $((__ukit_coord_ms % 1000))
# Marked while it forks: a copy killed before it drops the EXIT trap must not run it (see hook-input.sh).
UKIT_HOOK_FORKING=1
( sleep "$__ukit_coord_s" 2>/dev/null; kill -9 "$__ukit_coord_pid" 2>/dev/null ) <&- >/dev/null 2>&1 &
__ukit_killer_pid=$!
UKIT_HOOK_FORKING=0
wait "$__ukit_coord_pid" 2>/dev/null
STATUS=$?
# One redirect around both: bash 3.2 can reap the killed job between the two commands and would print its
# "Terminated: 15" job notice on the hook's stderr.
{ kill "$__ukit_killer_pid"; wait "$__ukit_killer_pid"; } 2>/dev/null
OUTPUT="$(cat "$__ukit_coord_out" 2>/dev/null)"
rm -f "$__ukit_coord_out"
# A coordinator that exits 0 but could not get a verdict out of the completion evaluator (killed at its time
# slice, hook deadline hit, evaluator crashed) answers with a fixed fail-closed block. Field telemetry: on a
# loaded machine one session took 170+ such blocks in a row — nothing the agent can do changes the outcome, so
# every block is a wasted turn. It is the same infrastructure failure as a crashed coordinator and shares its
# consecutive-failure breaker. The marker is JSON structure (a quote inside a reason string is escaped), so
# reason text can never forge it.
INFRA_BLOCK=0
if [ "$STATUS" -eq 0 ]; then
  case "$OUTPUT" in *'"policyOwner":"fail-closed"'*) INFRA_BLOCK=1 ;; esac
  # A handoff-cursor or task-watchdog block riding on the same decision is a real verdict about unfinished
  # work: never count it toward a release (those lanes own their own stall breakers).
  case "$OUTPUT" in *'also requested a block: '*) INFRA_BLOCK=0 ;; esac
fi
# Bounded diagnostic for a failed evaluation (status>128 = killed by signal N-128, e.g. 137 = the deadline killer's SIGKILL).
# Written to a private cache file only; never part of the decision text (the reason stays fixed and redacted).
if [ "$STATUS" -ne 0 ] || [ "$INFRA_BLOCK" -eq 1 ]; then
  mkdir -p "$PROJECT_ROOT/.ukit/storage/cache" 2>/dev/null
  { printf 'status=%s elapsed_s=%s deadline_ms=%s\n' "$STATUS" "$((SECONDS - __ukit_coord_t0))" "${__ukit_coord_ms}"; head -c 400 "$__ukit_coord_err" 2>/dev/null; printf '\n'; } > "$PROJECT_ROOT/.ukit/storage/cache/completion-gate-crash.last" 2>/dev/null
fi
[ "$__ukit_coord_err" = /dev/null ] || rm -f "$__ukit_coord_err"

CACHE_DIR="$PROJECT_ROOT/.ukit/storage/cache"
SESSION_KEY="$(printf '%s' "$INPUT" | sed -n 's/.*"session_id"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -1 | tr -c 'A-Za-z0-9_-' '_' | cut -c1-80)"
[ -n "$SESSION_KEY" ] || SESSION_KEY="unknown"
INFRA_FILE="$CACHE_DIR/completion-gate-infra.$SESSION_KEY.streak"
if [ "$INFRA_BLOCK" -eq 1 ]; then
  # Evaluator-failure breaker. Separate from the crash breaker below on purpose:
  #   - keyed per session, so one session's failures never count toward releasing another;
  #   - one epoch stamp per failure, and a release needs BOTH more than the cap of consecutive failures AND
  #     at least INFRA_MIN_SPAN_S of wall clock between the first failure and this one — an agent that
  #     simply stops again a few times in a row cannot talk its way out;
  #   - the release is announced as a blocked, non-complete outcome, never as a pass.
  INFRA_MIN_SPAN_S=120
  mkdir -p "$CACHE_DIR" 2>/dev/null
  NOW_S="$(date +%s)"
  # Consecutive means close in time as well: a failure left over from an earlier burst (the session then
  # sat idle with no real verdict to clear it) must not lend its age to a new burst of quick stops.
  INFRA_MAX_GAP_S=600
  LAST_S="$(grep '^[0-9][0-9]*$' "$INFRA_FILE" 2>/dev/null | tail -1)"
  case "$LAST_S" in ''|*[!0-9]*) LAST_S="$NOW_S" ;; esac
  [ $((NOW_S - LAST_S)) -le "$INFRA_MAX_GAP_S" ] || : > "$INFRA_FILE" 2>/dev/null
  printf '%s\n' "$NOW_S" >> "$INFRA_FILE" 2>/dev/null
  STREAK="$(grep -c '^[0-9][0-9]*$' "$INFRA_FILE" 2>/dev/null)"
  case "$STREAK" in ''|*[!0-9]*) STREAK=1 ;; esac
  FIRST_S="$(grep -m1 '^[0-9][0-9]*$' "$INFRA_FILE" 2>/dev/null)"
  case "$FIRST_S" in ''|*[!0-9]*) FIRST_S="$NOW_S" ;; esac
  MAX_STREAK="$(sed -n 's/.*"stopGateMaxCrashStreaks"[[:space:]]*:[[:space:]]*\([0-9][0-9]*\).*/\1/p' "$PROJECT_ROOT/.ukit/storage/config.json" 2>/dev/null | head -1)"
  case "$MAX_STREAK" in ''|*[!0-9]*) MAX_STREAK=3 ;; esac
  SPAN_S=$((NOW_S - FIRST_S))
  if [ "$STREAK" -gt "$MAX_STREAK" ] && [ "$SPAN_S" -ge "$INFRA_MIN_SPAN_S" ]; then
    : > "$INFRA_FILE" 2>/dev/null
    printf '%s\n' '{"systemMessage":"UKit stop coordinator released this stop after '"$STREAK"' consecutive stops over '"$SPAN_S"'s on which the completion evaluator could not finish (out of time or failed — usually a busy machine or slow disk). Completion was NOT verified: this is a blocked, non-complete outcome, not a pass — do not report the task as done on the strength of this release. If this keeps happening on an idle machine, run `ukit install`.","outcome":"blocked","complete":false}'
    exit 0
  fi
  # Under the cap: the coordinator's own fixed, redacted block goes through unchanged.
  printf '%s\n' "$OUTPUT"
  exit 0
fi

if [ "$STATUS" -ne 0 ]; then
  # BUG-C22-05: a PERSISTENT infrastructure failure must not block every Stop forever.
  # Byte-append one marker per failure; a clean run deletes the file, so the count
  # is consecutive failures, not lifetime failures. File-based (no node) so the
  # breaker still works when node itself is what is crashing.
  CRASH_FILE="$CACHE_DIR/completion-gate-crash.streak"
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

# A real verdict resets both consecutive-failure counts: the crash streak, and THIS session's
# evaluator-failure streak (other sessions keep theirs).
rm -f "$CACHE_DIR/completion-gate-crash.streak" 2>/dev/null
[ -s "$INFRA_FILE" ] && : > "$INFRA_FILE" 2>/dev/null

if [ -n "$OUTPUT" ]; then
  printf '%s\n' "$OUTPUT"
fi
