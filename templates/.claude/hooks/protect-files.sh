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
  ukit_stage_hook_input 2097152 truncate || exit 0
else
  # Runtime helper missing (pre-install tree): bounded inline staging keeps the
  # wrapper's own fail-loud/advisory behavior below alive.
  UKIT_INPUT_FILE="$(mktemp "${TMPDIR:-/tmp}/ukit-hook-in.XXXXXX")"
  head -c 2097153 > "$UKIT_INPUT_FILE" 2>/dev/null
  cat >/dev/null 2>&1
  if [ "$(wc -c < "$UKIT_INPUT_FILE" | tr -d '[:space:]')" -gt 2097152 ]; then
    truncate -s 2097152 "$UKIT_INPUT_FILE" 2>/dev/null
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi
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

if [ -z "$FILE_PATH" ]; then
  exit 0
fi

BASENAME=$(basename "$FILE_PATH")

# Allow .env.example explicitly
if [[ "$BASENAME" == ".env.example" ]]; then
  exit 0
fi

# Match exact sensitive filenames and directory components, never arbitrary substrings:
# `.env.d.ts` and `app.envrc` are source files, not secrets. The old `*".env"*`
# check blocked both, which could appear as a mysterious stopped edit.
PATH_SLASHED="/${FILE_PATH#/}"
PROTECTED_MATCH=""
case "$BASENAME" in
  .env|.env.local|.env.production|package-lock.json|yarn.lock)
    PROTECTED_MATCH="$BASENAME"
    ;;
esac
if [ -z "$PROTECTED_MATCH" ]; then
  case "$PATH_SLASHED" in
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
  printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"UKit protected-file guard blocked this edit. Ask the user to modify the protected file manually."}}'
  echo "BLOCKED: Cannot modify '$FILE_PATH' — matches protected pattern '$PROTECTED_MATCH'. Ask the user to modify this file manually." >&2
  exit 2
fi

exit 0
