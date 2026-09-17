# hook-input.sh — bounded stdin staging for UKit hook wrappers.
#
# H01 fix: wrappers must never materialize unbounded stdin in a shell
# variable before any deadline is armed. Source this file, stage stdin
# through ukit_stage_hook_input, then hand UKIT_INPUT_FILE (a path, never
# the payload) to Node or read a bounded view via command substitution.
#
# Usage:
#   source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh"
#   trap ukit_cleanup_hook_input EXIT
#   ukit_stage_hook_input 2097152 truncate || exit 0
#
# Policies:
#   truncate  — keep at most max_bytes; UKIT_INPUT_TRUNCATED=1 on overflow
#   temp-file — same bound; the staged file is the payload transport
#   refuse    — return 2 without staging when stdin exceeds max_bytes
#
# refuse is reserved for fail-closed security hooks (sensitive-data-guard):
# it returns 2 silently and never echoes payload bytes.

ukit_stage_hook_input() {
  local max_bytes="$1" policy="${2:-truncate}"
  local dir file size
  dir="$(mktemp -d "${TMPDIR:-/tmp}/ukit-hook-in.XXXXXX")" || return 1
  file="$dir/payload"
  head -c $((max_bytes + 1)) > "$file" 2>/dev/null
  # Drain the remainder so the producer never sees EPIPE; discarded bytes
  # are never materialized.
  cat > /dev/null 2>&1 || true
  size="$(wc -c < "$file" | tr -d '[:space:]')"
  UKIT_INPUT_TRUNCATED=0
  if [ "$size" -gt "$max_bytes" ]; then
    case "$policy" in
      refuse)
        rm -rf "$dir"
        UKIT_INPUT_FILE=""
        return 2
        ;;
      truncate|temp-file)
        truncate -s "$max_bytes" "$file" 2>/dev/null || { rm -rf "$dir"; return 1; }
        UKIT_INPUT_TRUNCATED=1
        ;;
      *)
        rm -rf "$dir"
        return 1
        ;;
    esac
  fi
  UKIT_INPUT_FILE="$file"
  return 0
}

ukit_cleanup_hook_input() {
  # TASK-019: emit the telemetry finish marker while the staged payload file
  # still exists (its mtime is the envelope start). Strictly advisory — the
  # marker never touches the hook's exit status, stdout, or stderr. The hook's
  # own exit status is captured BEFORE this function's conditionals reset $?.
  local __ukit_tel_rc=$?
  if [ "${UKIT_TEL_ARMED:-}" = "1" ] && command -v ukit_hook_telemetry_finish >/dev/null 2>&1; then
    UKIT_TEL_RC="$__ukit_tel_rc" ukit_hook_telemetry_finish
  fi
  if [ -n "${UKIT_INPUT_FILE:-}" ] && [ -f "$UKIT_INPUT_FILE" ]; then
    rm -f "$UKIT_INPUT_FILE"
    rmdir "$(dirname "$UKIT_INPUT_FILE")" 2>/dev/null || true
  fi
  UKIT_INPUT_FILE=""
  UKIT_INPUT_TRUNCATED=0
}
