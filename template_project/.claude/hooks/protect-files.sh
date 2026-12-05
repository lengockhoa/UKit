#!/bin/bash
# PreToolUse hook: UKit file guard wrapper (stdin staging only; policy in protect-files.mjs)
# Matched on: Edit|Write|MultiEdit|NotebookEdit|Bash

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
    # TASK-003: `deny`, not `ask` — ask auto-approves under bypassPermissions.
    ukit_emit_permission_decision deny "UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound), so protected-file gate cannot prove it safe."
  fi
# BUG-C21-01 / TASK-003: degraded input first attempts a bounded salvage of
# tool_input.file_path — a COMPLETE recovered path still gets the normal verdict
# below; an unrecoverable/incomplete one is refused with `deny` (never `ask`:
# bypassPermissions auto-approves ask on the direct host — review R1-1).
if ukit_input_degraded; then
  if UKIT_SALVAGED_FILE_PATH="$(ukit_salvage_tool_field "$UKIT_INPUT_FILE" "tool_input.file_path")"; then
    UKIT_SALVAGE_ACTIVE=1
  else
    ukit_emit_permission_decision deny "UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound) and the file path could not be recovered, so protected-file gate cannot prove it safe."
  fi
fi
else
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
    # TASK-223 + TASK-003: same emit shape as ukit_emit_permission_decision —
    # exit 0 on the direct host (non-zero discards stdout there), exit 2 inside
    # the omp chain. `deny`, never `ask`: bypassPermissions auto-approves ask.
    printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound), so protected-file gate cannot prove it safe."}}'
    echo "BLOCKED: protected-file gate could not inspect a truncated/stalled payload; refused fail-closed." >&2
    if [ -n "${UKIT_HOOK_CHAIN_RUNNER:-}" ]; then exit 2; fi
    exit 0
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi
# UKit v4: one implementation. The verdict (narrow protected set, rule IDs, Bash
# mutation targets) lives in protect-files.mjs; this wrapper only stages stdin and
# hands the staged file (or the salvaged path) to it. The module emits the decision
# with the same exit matrix (chain: ask + 2; direct host: deny + 0).
export INPUT_FILE="$UKIT_INPUT_FILE"
export UKIT_SALVAGE_ACTIVE="${UKIT_SALVAGE_ACTIVE:-0}"
export UKIT_SALVAGED_FILE_PATH="${UKIT_SALVAGED_FILE_PATH:-}"
if command -v node >/dev/null 2>&1 && [ -f "$SCRIPT_DIR/protect-files.mjs" ]; then
  node "$SCRIPT_DIR/protect-files.mjs"
  exit $?
fi
# Node/module missing: the guard cannot inspect the call — refuse fail-closed, never pass silently.
printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"UKit file guard is unavailable (node or protect-files.mjs missing); run ukit install."}}'
echo "BLOCKED: UKit file guard unavailable (fail-closed)." >&2
if [ -n "${UKIT_HOOK_CHAIN_RUNNER:-}" ]; then exit 2; fi
exit 0
