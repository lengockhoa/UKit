#!/bin/bash
# SessionStart hook: emit the deterministic PROJECT_IMPORTANT.md mandate envelope
# once per context epoch (docs/PROJECT_IMPORTANT_SPEC.md §6, §7, §9).
# ADVISORY ONLY — always exit 0. A missing runtime or a renderer failure degrades
# to the frozen `unreadable` warning line, never a raw exception, never a blocked
# session. No renderer logic lives here — the shared runtime module renders.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
SCRIPT="$PROJECT_ROOT/.claude/ukit/runtime/project-important.mjs"
UNREADABLE_WARNING='[UKit] PROJECT_IMPORTANT.md was not injected: the file could not be read. Run `ukit doctor`.'
PROJECT_IMPORTANT_FILE="$PROJECT_ROOT/PROJECT_IMPORTANT.md"
PROJECT_IMPORTANT_CACHE_DIR="$PROJECT_ROOT/.ukit/storage/cache"
PROJECT_IMPORTANT_CACHE="$PROJECT_IMPORTANT_CACHE_DIR/project-important.cache"

# Cache invalidation uses both metadata and a cheap content checksum. Metadata
# avoids reading a stable file twice in the common case, while the checksum
# catches in-place edits that preserve size and timestamp.
ukit_pi_fingerprint() {
  local metadata checksum
  # GNU coreutils first: it rejects '%m:%z:%i' outright, while BSD stat would
  # accept the GNU format string and silently print a filesystem summary.
  metadata="$(/usr/bin/stat -c '%Y:%s:%i' "$PROJECT_IMPORTANT_FILE" 2>/dev/null)"
  if [ -z "$metadata" ]; then
    metadata="$(/usr/bin/stat -f '%m:%z:%i' "$PROJECT_IMPORTANT_FILE" 2>/dev/null)"
  fi
  [ -n "$metadata" ] || return 1
  checksum="$(cksum < "$PROJECT_IMPORTANT_FILE" 2>/dev/null)" || return 1
  [ -n "$checksum" ] || return 1
  # The renderer is part of the key: a `ukit update` that changes the envelope
  # wording must not keep replaying bytes rendered by the previous runtime.
  renderer="$(cksum < "$SCRIPT" 2>/dev/null)" || return 1
  [ -n "$renderer" ] || return 1
  printf '%s|%s|%s' "$metadata" "$checksum" "$renderer"
}

# Resolve the runtime before consulting the cache. A stale cache must never
# hide a missing install or renderer, while a valid hit intentionally skips
# stdin staging: this advisory hook does not inspect its SessionStart payload,
# and waiting on a producer that holds the pipe open is the stall this hook is
# being fixed for (auto-prune-bash.sh, wired beside it, never reads stdin either).
if [ ! -f "$SCRIPT" ]; then
  printf '%s\n' "$UNREADABLE_WARNING"
  exit 0
fi

if [ -f "$PROJECT_IMPORTANT_FILE" ] && [ -f "$PROJECT_IMPORTANT_CACHE" ]; then
  __ukit_pi_key="$(ukit_pi_fingerprint 2>/dev/null)"
  if [ -n "$__ukit_pi_key" ]; then
    __ukit_pi_cache="$(cat "$PROJECT_IMPORTANT_CACHE" 2>/dev/null)"
    # Key on the first line; the rest is the renderer's exact stdout bytes.
    # Anything malformed (empty, key-only, wrong key) falls through to the
    # cold path, so a corrupt cache is a re-render, never a wrong answer.
    if [ "${__ukit_pi_cache%%$'\n'*}" = "$__ukit_pi_key" ] \
      && [ "$__ukit_pi_cache" != "$__ukit_pi_key" ]; then
      __ukit_pi_hit="${__ukit_pi_cache#"$__ukit_pi_key"$'\n'}"
      if [ -n "$__ukit_pi_hit" ]; then
        printf '%s\n' "$__ukit_pi_hit"
        exit 0
      fi
    fi
  fi
fi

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

# The wrapped runtime self-arms on UKIT_HOOK_DEADLINE_MS (SCRIPT_ARM/EXIT_ARM),
# so a wedged read exits 0 inside the deadline instead of orphaning a node child.
INPUT="$(cat "$UKIT_INPUT_FILE" 2>/dev/null)"
OUTPUT=$(printf '%s' "$INPUT" | UKIT_PROJECT_ROOT="$PROJECT_ROOT" UKIT_HARNESS=claude-code UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-3000}" node "$SCRIPT" 2>/dev/null)
STATUS=$?

if [ "$STATUS" -ne 0 ] || [ -z "$OUTPUT" ]; then
  printf '%s\n' "$UNREADABLE_WARNING"
  exit 0
fi

# Cache writes are advisory and atomic. Recompute the key after rendering so a
# file edit racing the renderer cannot publish bytes under an old fingerprint.
__ukit_pi_render_key=""
if [ -f "$PROJECT_IMPORTANT_FILE" ]; then
  __ukit_pi_render_key="$(ukit_pi_fingerprint 2>/dev/null)"
fi
if [ -n "$__ukit_pi_render_key" ]; then
  if mkdir -p "$PROJECT_IMPORTANT_CACHE_DIR" 2>/dev/null; then
    __ukit_pi_tmp="$PROJECT_IMPORTANT_CACHE.tmp.$$"
    if printf '%s\n%s' "$__ukit_pi_render_key" "$OUTPUT" > "$__ukit_pi_tmp" 2>/dev/null \
      && mv -f "$__ukit_pi_tmp" "$PROJECT_IMPORTANT_CACHE" 2>/dev/null; then
      :
    else
      rm -f "$__ukit_pi_tmp" 2>/dev/null || true
    fi
  fi
fi

printf '%s\n' "$OUTPUT"
exit 0
