#!/bin/bash
# Stop hook: lightweight command-based quality gate (low-token)
# Blocks stopping only when source code was edited in this session without any test command run.

INPUT=$(cat)
STOP_ACTIVE=$(echo "$INPUT" | jq -r '.stop_hook_active // false')
TRANSCRIPT_PATH=$(echo "$INPUT" | jq -r '.transcript_path // empty')

# Prevent infinite stop-loop
if [ "$STOP_ACTIVE" = "true" ]; then
  exit 0
fi

if [ -z "$TRANSCRIPT_PATH" ] || [ ! -f "$TRANSCRIPT_PATH" ]; then
  exit 0
fi

# Detect whether source code files were edited/written in this session
CODE_EDITED=false
if grep -Eq '"tool_name"\s*:\s*"(Edit|Write)"' "$TRANSCRIPT_PATH" && \
   grep -Eq '"file_path"\s*:\s*"[^"]+\.(js|jsx|ts|tsx|mjs|cjs|vue|svelte|py|go|rs|java|rb|php|cs|c|cpp)"' "$TRANSCRIPT_PATH"; then
  CODE_EDITED=true
fi

if [ "$CODE_EDITED" != "true" ]; then
  exit 0
fi

# Detect whether any test command was run in this session
TEST_RAN=false
if grep -Eiq '"command"\s*:\s*"[^"]*(yarn\s+test|yarn\s+vitest|vitest\s+run|vitest|npm\s+test|pnpm\s+test|jest|go\s+test|pytest|cargo\s+test)"' "$TRANSCRIPT_PATH"; then
  TEST_RAN=true
fi

if [ "$TEST_RAN" != "true" ]; then
  echo "Quality gate: source files were changed but no test command was detected in this session. Run tests before finishing (example: yarn test or vitest run)." >&2
  exit 2
fi

exit 0
