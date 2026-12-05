#!/bin/bash
# PreToolUse hook: UKit-owned context tiers (compact.bestTokens/okTokens/mandatoryTokens/
# stopTokens = 100k/150k/200k/250k, independent of any model window; legacy hardCapTokens
# maps to stopTokens).
#   < 150k          silent here (the UserPromptSubmit guard owns the green/yellow lines)
#   150k - 200k     orange advisory: land the item, persist, delegate, start nothing new
#   200k - 250k     red advisory: over the mandatory line, persist now
#   >= 250k         STOP: BLOCKS new Edit/Write/Bash (exit 2) EXCEPT persist-to-disk writes
#                   (docs/STATUS.md, docs/AI_HANDOFF/**, .ukit/**). Compaction is always
#                   automatic: the host auto-compacts (window 180k, see contextBudget.js) and
#                   UKit restores the work, so the message never asks the user to /compact.
# Real compaction resets the tracked counter (PreCompact hook, or compact_boundary entries
# in the transcript), which releases the block. Config toggle: compact.hardCapBlock=false
# silences the gate entirely. Infrastructure failures stay fail-open.

PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
if source "$HOOK_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
# TASK-019: arm advisory latency telemetry; the finish row is written by the
# shared cleanup path before the staged payload is removed. A missing
# runtime (pre-install tree) simply leaves telemetry off.
source "$HOOK_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
  trap ukit_cleanup_hook_input EXIT
  # Bounded stdin (H01): stage before anything reads it; Node gets a path, never the payload.
  ukit_stage_hook_input 2097152 truncate
  __ukit_main_stage_rc=$?
  if [ "$__ukit_main_stage_rc" -ne 0 ]; then
    # Infra failure during staging: advisory gate fails open (never blocks).
    printf '%s\n' '{"systemMessage":"UKit context hard-cap gate: could not read the tool-call payload; this call proceeded without the context check."}'
    exit 0
  fi
  # BUG-C21-01 / TASK-003: degraded input first salvages tool_name — a COMPLETE
  # recovered name takes the normal path below; an unrecoverable one fails open.
  if ukit_input_degraded; then
    if UKIT_SALVAGED_TOOL_NAME="$(ukit_salvage_tool_field "$UKIT_INPUT_FILE" "tool_name")"; then
      UKIT_SALVAGE_ACTIVE=1
    else
      printf '%s\n' '{"systemMessage":"UKit context hard-cap gate: payload truncated and tool name unrecoverable; this call proceeded without the context check."}'
      exit 0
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
    printf '%s\n' '{"systemMessage":"UKit context hard-cap gate: payload truncated/stalled; this call proceeded without the context check."}'
    exit 0
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi

INPUT_FILE="$UKIT_INPUT_FILE" PROJECT_ROOT="$PROJECT_ROOT" UKIT_SALVAGE_ACTIVE="${UKIT_SALVAGE_ACTIVE:-0}" UKIT_SALVAGED_TOOL_NAME="${UKIT_SALVAGED_TOOL_NAME:-}" node "$HOOK_DIR/../ukit/runtime/context-hardcap-core.mjs"

NODE_RC=$?
# Exit 2 is the deliberate STOP-tier block (message already on stderr); pass it through.
if [ "$NODE_RC" -eq 2 ]; then
  exit 2
fi
# Fail-open parity with the in-proc step: a node crash means the advisory was never
# evaluated — announce the degrade (SPEC §8) and release.
if [ "$NODE_RC" -ne 0 ]; then
  printf '%s\n' '{"systemMessage":"UKit context hard-cap gate: evaluation crashed before finishing; this tool call proceeded without the context check. Run `ukit install` if this repeats."}'
  exit 0
fi
exit 0
