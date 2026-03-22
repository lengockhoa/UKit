#!/bin/bash
# PreToolUse hook: Block dangerous bash commands
# Matched on: Bash

INPUT=$(cat)
COMMAND=$(echo "$INPUT" | jq -r '.tool_input.command // empty')

if [ -z "$COMMAND" ]; then
  exit 0
fi

# Dangerous patterns to block
DANGEROUS_PATTERNS=(
  "rm -rf /"
  "rm -rf ~"
  "rm -rf \\.?\\.([[:space:]]|$)"
  "git push --force"
  "git push -f "
  "git reset --hard"
  "git clean -fd"
  "git checkout \."
  "git restore \."
  "> /dev/sda"
  "mkfs\."
  ":(){ :|:& };:"
  "dd if=/dev/"
)

for pattern in "${DANGEROUS_PATTERNS[@]}"; do
  if echo "$COMMAND" | grep -qE "$pattern"; then
    echo "BLOCKED: Dangerous command detected matching pattern '$pattern'. This command could cause irreversible damage. Ask the user to run it manually if truly needed." >&2
    exit 2
  fi
done

# Warn about broad rm usage (rm -rf with a path)
if echo "$COMMAND" | grep -qE "rm\s+(-[a-zA-Z]*f[a-zA-Z]*\s+|--force\s+)"; then
  # Allow rm -f on specific single files, block rm -rf on directories
  if echo "$COMMAND" | grep -qE "rm\s+(-[a-zA-Z]*r[a-zA-Z]*f|rf|-[a-zA-Z]*fr)"; then
    echo "BLOCKED: 'rm -rf' detected. Recursive force-delete is blocked. Remove files individually or ask the user to confirm." >&2
    exit 2
  fi
fi

exit 0
