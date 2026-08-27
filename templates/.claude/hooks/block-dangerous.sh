#!/bin/bash
# PreToolUse hook: Block dangerous bash commands
# Matched on: Bash

INPUT=$(cat)
COMMAND=$(echo "$INPUT" | jq -r '.tool_input.command // empty')

if [ -z "$COMMAND" ]; then
  exit 0
fi

# A command like `grep "rm -rf" file.sh` or `echo "rm -rf /"` merely mentions the
# text of a dangerous pattern as data — it does not execute it. Naively substring-matching
# the raw command line false-positives on any search/print of that text. Scrub quoted
# spans before pattern-matching, but ONLY when the invoked command is a pure text tool
# AND its output cannot reach a shell (no piping into bash/sh/zsh/eval/xargs), since
# `echo "rm -rf /" | bash` really does execute the quoted text.
SAFE_TEXT_CMD_REGEX='^(grep|egrep|fgrep|rg|ag|awk|sed|echo|printf|cat)$'
PIPE_TO_SHELL_REGEX='\|[[:space:]]*(bash|sh|zsh|eval|xargs)([[:space:]]|$)'

CMD_HEAD=$(echo "$COMMAND" | sed -E 's/^[[:space:]]*//' | awk '{print $1}' | xargs -I{} basename {} 2>/dev/null)

SCAN_COMMAND="$COMMAND"
if echo "$CMD_HEAD" | grep -qE "$SAFE_TEXT_CMD_REGEX" && ! echo "$COMMAND" | grep -qE "$PIPE_TO_SHELL_REGEX"; then
  SCAN_COMMAND=$(printf '%s' "$COMMAND" | sed -E "s/'[^']*'/'Q'/g; s/\"[^\"]*\"/\"Q\"/g")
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
  if echo "$SCAN_COMMAND" | grep -qE "$pattern"; then
    echo "BLOCKED: Dangerous command detected matching pattern '$pattern'. This command could cause irreversible damage. Ask the user to run it manually if truly needed." >&2
    exit 2
  fi
done

# Handle rm commands: allow safe cleanup targets, block risky recursive force-deletes
if echo "$SCAN_COMMAND" | grep -qE "(^|[;&|[:space:]])rm([[:space:]]|$)"; then
  if echo "$SCAN_COMMAND" | grep -qE "rm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|--recursive\s+--force|--force\s+--recursive|--recursive\s+-f|-f\s+--recursive)"; then
    SAFE_DELETE_REGEX='(^|[[:space:]])(\./)?(dist|build|coverage|\.next|\.nuxt|\.turbo|tmp|temp|\.cache|node_modules)(/|[[:space:]]|$)'
    UNSAFE_TARGET_REGEX='(^|[[:space:]])(/|~|\.\.?($|/)|\.($|/))'

    # Check the allowlist first: `./dist` legitimately contains a leading "./" that would
    # otherwise be mistaken for a bare current-directory target by UNSAFE_TARGET_REGEX below.
    if echo "$SCAN_COMMAND" | grep -qE "$SAFE_DELETE_REGEX"; then
      :
    elif echo "$SCAN_COMMAND" | grep -qE "$UNSAFE_TARGET_REGEX"; then
      echo "BLOCKED: Unsafe delete target detected. Refusing recursive force-delete." >&2
      exit 2
    else
      echo "BLOCKED: 'rm -rf' is only auto-allowed for safe cleanup targets (dist/build/coverage/.next/.nuxt/.turbo/tmp/.cache/node_modules)." >&2
      exit 2
    fi
  fi
fi

exit 0
