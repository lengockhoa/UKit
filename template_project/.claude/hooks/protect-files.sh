#!/bin/bash
# PreToolUse hook: Block edits to sensitive/protected files
# Matched on: Edit|Write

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
if [ "${UKIT_SALVAGE_ACTIVE:-0}" = "1" ]; then
  # TASK-003: degraded path already recovered a COMPLETE file_path — skip the
  # normal extraction (the staged prefix would not parse anyway).
  FILE_PATH="$UKIT_SALVAGED_FILE_PATH"
else
INPUT="$(cat "$UKIT_INPUT_FILE")"
# jq is absent on stock macOS. Keep jq as the low-latency normal path, but fall back to
# UKit's required Node runtime so a missing optional binary cannot disable this gate.
if command -v jq >/dev/null 2>&1 && jq --version >/dev/null 2>&1; then
  FILE_PATH=$(printf '%s' "$INPUT" | jq -r '.tool_input.file_path // empty')
else
  FILE_PATH=$(printf '%s' "$INPUT" | node -e '
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || 3000;
setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();
const chunks = [];
process.stdin.on("data", (chunk) => chunks.push(chunk));
process.stdin.on("end", () => {
  try {
    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    process.stdout.write(typeof payload?.tool_input?.file_path === "string" ? payload.tool_input.file_path : "");
  } catch {}
});
' 2>/dev/null)
fi
fi

if [ -z "$FILE_PATH" ]; then
  exit 0
fi

# TASK-C97-008 (FR-M3-002): match backslash / Windows-shaped spellings the same
# as forward-slash ones. Normalize separators for LEXICAL basename/component
# matching ONLY — no filesystem resolution, no path writes, and no native
# Windows claim. `${var//pat/rep}` is a bash builtin, so this holds with or
# without jq. The original path stays in the stderr diagnostic; stdout keeps the
# generic reason and never exposes it.
MATCH_PATH="${FILE_PATH//\\//}"

BASENAME=$(basename "$MATCH_PATH")

# Allow .env.example explicitly
# Lowercased copy for matching: macOS/Windows filesystems are case-insensitive, so
# `.ENV` / `Yarn.lock` are the same protected files. (tr, not ${var,,}: bash 3.2.)
BASENAME_LC=$(printf '%s' "$BASENAME" | tr '[:upper:]' '[:lower:]')

if [[ "$BASENAME_LC" == ".env.example" ]]; then
  exit 0
fi

# Match exact sensitive filenames and directory components, never arbitrary substrings:
# `.env.d.ts` and `app.envrc` are source files, not secrets. The old `*".env"*`
# check blocked both, which could appear as a mysterious stopped edit.
PATH_SLASHED="/${MATCH_PATH#/}"
# Directory components are case-folded like the basename: `.GIT/config` / `Node_Modules/x` /
# `.CLAUDE/settings.local.json` are the same protected paths on case-insensitive filesystems.
PATH_SLASHED_LC=$(printf '%s' "$PATH_SLASHED" | tr '[:upper:]' '[:lower:]')
PROTECTED_MATCH=""
# `.env.<anything>` (.env.staging, .env.development.local, ...) holds secrets just like
# `.env.local`; only the committed templates and the `.d.ts` typing file are source.
case "$BASENAME_LC" in
  .env.sample|.env.template|.env.dist|.env.d.ts)
    ;;
  .env|.env.*|package-lock.json|yarn.lock)
    PROTECTED_MATCH="$BASENAME"
    ;;
esac
if [ -z "$PROTECTED_MATCH" ]; then
  case "$PATH_SLASHED_LC" in
    */.git/*) PROTECTED_MATCH=".git/" ;;
    */node_modules/*) PROTECTED_MATCH="node_modules/" ;;
    */.claude/settings.local.json) PROTECTED_MATCH=".claude/settings.local.json" ;;
    */.ukit/storage/security/*) PROTECTED_MATCH=".ukit/storage/security/" ;;
  esac
fi

if [ -n "$PROTECTED_MATCH" ]; then
  # A stderr-only refusal can look like a silent stall when the host does not render
  # hook stderr. Do not expose the path/pattern on stdout: the generic explanation is
  # enough for the user and avoids leaking a potentially sensitive filename.
  # TASK-223: emit through the centralized helper — exit 0 on the direct host so the
  # structured decision survives (non-zero discards stdout there), exit 2 in the omp
  # chain whose bridge parses stdout only on code 2. Probe verdict (2026-09-20):
  # under bypassPermissions an exit-0 `ask` auto-approves — dead for a protected-file
  # refusal — so the direct host emits `deny`; the chain keeps `ask` for the human.
  __ukit_protect_reason='UKit protected-file guard blocked this edit. Ask the user to modify the protected file manually.'
  if command -v ukit_emit_permission_decision >/dev/null 2>&1; then
    if [ -n "${UKIT_HOOK_CHAIN_RUNNER:-}" ]; then
      ukit_emit_permission_decision ask "$__ukit_protect_reason"
    else
      ukit_emit_permission_decision deny "$__ukit_protect_reason"
    fi
  fi
  # Helper unavailable (pre-install tree): same decision/exit matrix inline.
  if [ -n "${UKIT_HOOK_CHAIN_RUNNER:-}" ]; then
    printf '%s\n' "{\"hookSpecificOutput\":{\"hookEventName\":\"PreToolUse\",\"permissionDecision\":\"ask\",\"permissionDecisionReason\":\"$__ukit_protect_reason\"}}"
    echo "BLOCKED: Cannot modify '$FILE_PATH' — matches protected pattern '$PROTECTED_MATCH'. Ask the user to modify this file manually." >&2
    exit 2
  fi
  printf '%s\n' "{\"hookSpecificOutput\":{\"hookEventName\":\"PreToolUse\",\"permissionDecision\":\"deny\",\"permissionDecisionReason\":\"$__ukit_protect_reason\"}}"
  echo "BLOCKED: Cannot modify '$FILE_PATH' — matches protected pattern '$PROTECTED_MATCH'. Ask the user to modify this file manually." >&2
  exit 0
fi

exit 0
