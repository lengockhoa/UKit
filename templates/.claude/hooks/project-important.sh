#!/bin/bash
# SessionStart hook: emit the deterministic PROJECT_IMPORTANT.md mandate envelope
# once per context epoch (docs/PROJECT_IMPORTANT_SPEC.md §6, §7, §9).
# ADVISORY ONLY — always exit 0. A missing runtime or a renderer failure degrades
# to the frozen `unreadable` warning line, never a raw exception, never a blocked
# session. No renderer logic lives here — the shared runtime module renders.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
if source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
# Arm advisory latency telemetry when available; a missing runtime (pre-install
# tree) simply leaves telemetry off.
source "$SCRIPT_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
  trap ukit_cleanup_hook_input EXIT
  # Bounded stdin (H01): the SessionStart payload is unused, but it still flows
  # through the staging bound so a producer that never closes the pipe cannot
  # hold this hook open (R4.5).
  ukit_stage_hook_input 1048576 truncate
  __ukit_main_stage_rc=$?
  if [ "$__ukit_main_stage_rc" -ne 0 ]; then
    # Infra failure during staging (mktemp/truncate): payload was never
    # inspected — announce the degrade (SPEC §8), never a silent pass.
    ukit_emit_input_degraded advisory "project-important"
  fi
# BUG-C21-01: a truncated/stalled staged payload must be announced (SPEC §8), never silently passed.
ukit_input_degraded && ukit_emit_input_degraded advisory "project-important"
else
  # Runtime helper missing (pre-install tree): the SAME bounded staging,
  # inline — read cap+1 in the background, bound the wait, never drain with an
  # unconditional `cat`.
  UKIT_INPUT_FILE="$(mktemp "${TMPDIR:-/tmp}/ukit-hook-in.XXXXXX")"
  if [ -e /dev/fd/0 ]; then
    exec 8<&0
    head -c 1048577 <&8 > "$UKIT_INPUT_FILE" 2>/dev/null &
  else
    head -c 1048577 > "$UKIT_INPUT_FILE" 2>/dev/null &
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
  if [ "$__ukit_stage_rc" -ne 0 ]; then
    # BUG-C21-01 fallback parity (SPEC §8): a stalled SessionStart payload is
    # announced, never silently swallowed.
    rm -f "$UKIT_INPUT_FILE"
    UKIT_INPUT_FILE=""
    printf '%s\n' '{"systemMessage":"UKit project-important: session payload stalled during stdin staging; skipped this pass rather than act on incomplete input."}'
    exit 0
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi

PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
SCRIPT="$PROJECT_ROOT/.claude/ukit/runtime/project-important.mjs"
UNREADABLE_WARNING='[UKit] PROJECT_IMPORTANT.md was not injected: the file could not be read. Run `ukit doctor`.'

if [ ! -f "$SCRIPT" ]; then
  printf '%s\n' "$UNREADABLE_WARNING"
  exit 0
fi

# The wrapped runtime self-arms on UKIT_HOOK_DEADLINE_MS (SCRIPT_ARM/EXIT_ARM),
# so a wedged read exits 0 inside the deadline instead of orphaning a node child.
INPUT="$(cat "$UKIT_INPUT_FILE" 2>/dev/null)"
OUTPUT=$(printf '%s' "$INPUT" | UKIT_PROJECT_ROOT="$PROJECT_ROOT" UKIT_HARNESS=claude-code UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-3000}" node "$SCRIPT" 2>/dev/null)
STATUS=$?

if [ "$STATUS" -ne 0 ] || [ -z "$OUTPUT" ]; then
  printf '%s\n' "$UNREADABLE_WARNING"
  exit 0
fi

printf '%s\n' "$OUTPUT"
exit 0
