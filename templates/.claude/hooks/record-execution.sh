#!/bin/bash
# PostToolUse hook: persist session-scoped source/write/verification receipts.
# ADVISORY ONLY — always exit 0. A missing or failing runtime must be loud, not a silent pass.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh"
trap ukit_cleanup_hook_input EXIT
# Bounded stdin (H01): receipts can legitimately be large, so the staged file
# is the transport and the shell var only mirrors the capped payload.
ukit_stage_hook_input 33554432 temp-file || exit 0
INPUT="$(cat "$UKIT_INPUT_FILE")"
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
SCRIPT="$PROJECT_ROOT/.claude/ukit/runtime/execution-ledger.mjs"

if [ ! -f "$SCRIPT" ]; then
  printf '%s\n' '{"systemMessage":"UKit record execution: runtime script missing — run: ukit install"}'
  exit 0
fi

OUTPUT=$(printf '%s' "$INPUT" | UKIT_HARNESS=claude-code UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-3000}" node "$SCRIPT" --record)
STATUS=$?

if [ "$STATUS" -ne 0 ]; then
  printf '%s\n' '{"systemMessage":"UKit record execution: runtime script failed — run: ukit install"}'
  exit 0
fi

if [ -n "$OUTPUT" ]; then
  printf '%s\n' "$OUTPUT"
fi
