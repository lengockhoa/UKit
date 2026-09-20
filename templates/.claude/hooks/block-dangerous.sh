#!/bin/bash
# PreToolUse hook: Block dangerous bash commands
# Matched on: Bash
#
# C40 TASK-003: this script is a THIN WRAPPER. The single source of truth for
# command extraction, quoted-span scrub, the pattern table, the rm allowlist
# and every verdict byte is block-dangerous.mjs (SPEC §14 — one implementation
# of a fail-closed gate; this shell keeps staging, the degraded-input salvage
# path, telemetry, and the env contract so direct/debug invocation and
# git-revert rollback keep working).

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOOK_DIR="$SCRIPT_DIR"
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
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
    ukit_emit_permission_decision deny "UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound), so dangerous-command gate cannot prove it safe."
  fi
# BUG-C21-01 / TASK-003: a truncated/stalled staged payload used to be announced
# as a blanket `ask` — but `ask` auto-approves under bypassPermissions (direct
# host) = the gate silently skipped. Now the degraded path first attempts a
# bounded salvage of tool_input.command: a COMPLETE recovered command still gets
# the normal verdict below; an unrecoverable/incomplete one is refused with
# `deny` (the only verdict both hosts treat as closed — review R1-1).
if ukit_input_degraded; then
  if UKIT_SALVAGED_COMMAND="$(ukit_salvage_tool_field "$UKIT_INPUT_FILE" "tool_input.command")"; then
    UKIT_SALVAGE_ACTIVE=1
  else
    ukit_emit_permission_decision deny "UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound) and the command could not be recovered, so dangerous-command gate cannot prove it safe."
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
    # under a direct host the JSON only reaches the permission pipeline on exit
    # 0; the omp chain needs exit 2 (marker exported by hook-chain-runner.mjs).
    # The decision is `deny`, never `ask`: bypassPermissions auto-approves ask.
    printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound), so dangerous-command gate cannot prove it safe."}}'
    echo "BLOCKED: dangerous-command gate could not inspect a truncated/stalled payload; refused fail-closed." >&2
    if [ -n "${UKIT_HOOK_CHAIN_RUNNER:-}" ]; then exit 2; fi
    exit 0
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi

# Delegate to the module: identical env contract the bash glue consumed.
# realpath parity (TASK-013): the pre-port gate failed closed when the system
# `realpath` was unavailable; the module resolves in-proc via Node, so the
# wrapper forwards the dependency signal — no realpath binary -> canonical
# containment cannot be proven -> allowlist targets defer, never allow.
command -v realpath >/dev/null 2>&1 || UKIT_REALPATH_MISSING=1
INPUT_FILE="$UKIT_INPUT_FILE" PROJECT_ROOT="$PROJECT_ROOT" UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-3000}" UKIT_SALVAGE_ACTIVE="${UKIT_SALVAGE_ACTIVE:-0}" UKIT_SALVAGED_COMMAND="${UKIT_SALVAGED_COMMAND:-}" UKIT_REALPATH_MISSING="${UKIT_REALPATH_MISSING:-0}" node "$HOOK_DIR/block-dangerous.mjs"
NODE_RC=$?
# BUG-C21-03 parity (fail-closed): a node crash means the payload was never
# fully inspected — announce + block, never a silent non-blocking hook error.
if [ "$NODE_RC" -ne 0 ] && [ "$NODE_RC" -ne 2 ]; then
  printf '%s\n' '{"systemMessage":"UKit dangerous-command gate crashed before finishing its scan; blocked fail-closed rather than pass an uninspected payload. Run `ukit install` if this repeats."}'
  echo "BLOCKED: dangerous-command gate crashed (exit $NODE_RC); payload never inspected (fail-closed)." >&2
  exit 2
fi
exit "$NODE_RC"
