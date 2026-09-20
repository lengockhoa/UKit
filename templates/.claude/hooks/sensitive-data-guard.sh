#!/bin/bash
# PreToolUse (Read|Grep|Bash) + UserPromptSubmit hook: sensitive-data gate.
#
# Blocks sensitive data — API keys, private keys, credentials, secret files —
# from being sent to the AI. Detection is format-true only (owner directive
# "chặn khi thấy rõ" after repeated false positives): a text match must itself
# BE a credential — a vendor-formatted key, a private key block, or a JWT.
# Keyword-assignment guessing and loose bearer matching are gone on purpose;
# code, config snippets, hashes and encoded blobs flow. Detection covers three
# egress channels into model context:
#   1. Read/Grep of secret files (.env*, *.pem, id_rsa, credentials.json, ...)
#   2. Bash commands that dump secrets (cat .env, bare `env`, curl -u user:pass,
#      URL-embedded credentials, any high-confidence token in the command text)
#   3. UserPromptSubmit prompt text containing high-confidence secret patterns;
#      complete machine-generated envelopes are delivered with a redacted advisory
#
# FAIL-CLOSED on detection (exit 2). Never echoes the detected value — only a
# redacted preview plus a truncated sha256 (12 hex chars: enough for the human
# to verify, not enough for the model to forge an allowlist entry).
#
# User escape hatches (explicit human action only):
#   - security.sensitiveDataGate=false in .ukit/storage/config.json disables the gate
#   - .ukit/storage/security/allowlist.json { values: [sha256...], paths: [...] }
#     approves exact secrets / file paths (protect-files.sh blocks model edits there)
#
# Fails open only when there is nothing to scan (malformed stdin, no channel):
# a broken gate must not brick every session, but every real detection blocks.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOOK_DIR="$SCRIPT_DIR"
SCRIPT_PATH="$HOOK_DIR/../ukit/runtime/sensitive-value-scanner.mjs"
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
# Bounded stdin (H01). TASK-003: staging uses `truncate` so a cut payload can be
# SALVAGED — when the decision-relevant field is provably complete the guard
# runs the real scan on it; when it cannot be recovered the gate refuses
# fail-closed (exit 2 + §8 systemMessage, never `ask`: bypassPermissions
# auto-approves `ask` on the direct host — review R1-1).
# shellcheck source=/dev/null
if source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
# TASK-019: arm advisory latency telemetry; the finish row is written by the
# shared cleanup path before the staged payload is removed. A missing
# runtime (pre-install tree) simply leaves telemetry off.
source "$SCRIPT_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
  trap ukit_cleanup_hook_input EXIT
  ukit_stage_hook_input 2097152 truncate
  STAGE_RC=$?
  if [ "$STAGE_RC" -ne 0 ]; then
    # BUG-C21-02: a fail-closed refusal must never be a SILENT block — emit the
    # §8 reason (labels only, no payload bytes) so the user sees why it stopped.
    # Any non-zero rc is fail-closed: rc=1 is a staging infra failure and a bare
    # exit 1 is a *non-blocking* hook error that would let unscanned input pass.
    printf '%s\n' '{"systemMessage":"UKit sensitive-data gate blocked this call: the payload could not be staged within bounds (oversized or stalled stdin), so it was never scanned. Fail-closed — reduce the payload or check for a stalled producer."}'
    echo 'BLOCKED (sensitive data gate): payload could not be staged within bounds; never scanned (fail-closed).' >&2
    exit 2
  fi
  # TASK-003 degraded-path salvage: recover hook_event_name + the channel's
  # scanned field (prompt for UserPromptSubmit; tool_name + the decision field
  # for PreToolUse Read/Grep/Bash). Every salvage step must prove its field
  # COMPLETE; any failure refuses fail-closed — a partial field is never
  # scanned (a truncated dangerous shape could parse benign = fail-open).
  if ukit_input_degraded; then
    __ukit_salvage_fail() {
      printf '%s\n' '{"systemMessage":"UKit sensitive-data gate blocked this call: the tool-call payload was truncated or stalled during stdin staging and its scanned field could not be recovered intact, so it was never scanned. Fail-closed — reduce the payload or check for a stalled producer."}'
      echo 'BLOCKED (sensitive data gate): truncated/stalled payload; scanned field unrecoverable — refused fail-closed.' >&2
      exit 2
    }
    UKIT_SALVAGED_EVENT="$(ukit_salvage_tool_field "$UKIT_INPUT_FILE" "hook_event_name")" || __ukit_salvage_fail
    UKIT_SALVAGED_TOOL_NAME=""
    UKIT_SALVAGED_FIELD_NAME=""
    UKIT_SALVAGED_FIELD_VALUE=""
    case "$UKIT_SALVAGED_EVENT" in
      UserPromptSubmit)
        UKIT_SALVAGED_FIELD_NAME="prompt"
        UKIT_SALVAGED_FIELD_VALUE="$(ukit_salvage_tool_field "$UKIT_INPUT_FILE" "prompt")" || __ukit_salvage_fail
        ;;
      PreToolUse)
        UKIT_SALVAGED_TOOL_NAME="$(ukit_salvage_tool_field "$UKIT_INPUT_FILE" "tool_name")" || __ukit_salvage_fail
        case "$UKIT_SALVAGED_TOOL_NAME" in
          Read) UKIT_SALVAGED_FIELD_NAME="file_path" ;;
          Grep) UKIT_SALVAGED_FIELD_NAME="path" ;;
          Bash) UKIT_SALVAGED_FIELD_NAME="command" ;;
          *) __ukit_salvage_fail ;;
        esac
        UKIT_SALVAGED_FIELD_VALUE="$(ukit_salvage_tool_field "$UKIT_INPUT_FILE" "tool_input.$UKIT_SALVAGED_FIELD_NAME")" || __ukit_salvage_fail
        ;;
      *) __ukit_salvage_fail ;;
    esac
    UKIT_SALVAGE_ACTIVE=1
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
    # Fail-closed: an unstaged/oversized payload was never inspected
    # (exit 2 blocks; 1 would be a non-blocking hook error). BUG-C21-02: the
    # refusal announces its §8 reason — a silent block is indistinguishable
    # from a stall in the UI.
    rm -f "$UKIT_INPUT_FILE"
    printf '%s\n' '{"systemMessage":"UKit sensitive-data gate blocked this call: the payload could not be staged within bounds (oversized or stalled stdin), so it was never scanned. Fail-closed — reduce the payload or check for a stalled producer."}'
    echo 'BLOCKED (sensitive data gate): payload could not be staged within bounds; never scanned (fail-closed).' >&2
    exit 2
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi

INPUT_FILE="$UKIT_INPUT_FILE" PROJECT_ROOT="$PROJECT_ROOT" SCRIPT_PATH="$SCRIPT_PATH" UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-3000}" UKIT_SALVAGE_ACTIVE="${UKIT_SALVAGE_ACTIVE:-0}" UKIT_SALVAGED_EVENT="${UKIT_SALVAGED_EVENT:-}" UKIT_SALVAGED_TOOL_NAME="${UKIT_SALVAGED_TOOL_NAME:-}" UKIT_SALVAGED_FIELD_NAME="${UKIT_SALVAGED_FIELD_NAME:-}" UKIT_SALVAGED_FIELD_VALUE="${UKIT_SALVAGED_FIELD_VALUE:-}" node "$HOOK_DIR/sensitive-data-guard.mjs"
NODE_RC=$?
# BUG-C21-03: a node crash (any non-blocking non-zero exit) means the payload
# was never fully scanned — fail-closed parity: announce + block, never a
# silent non-blocking hook error.
if [ "$NODE_RC" -ne 0 ] && [ "$NODE_RC" -ne 2 ]; then
  printf '%s\n' '{"systemMessage":"UKit sensitive-data gate crashed before finishing its scan; blocked fail-closed rather than pass an uninspected payload. Run `ukit install` if this repeats."}'
  echo "BLOCKED (sensitive data gate): scanner process exited $NODE_RC; payload never inspected (fail-closed)." >&2
  exit 2
fi
exit "$NODE_RC"
