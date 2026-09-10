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

# Dangerous detections surface as a structured `ask` decision (stdout JSON) so a human
# decides; exit 2 still refuses the call for harnesses that ignore structured output.
# The raw command and the matched pattern are NEVER echoed — arguments and comments can
# carry secrets, and the pattern text itself restates the dangerous command.
emit_dangerous_decision() {
  REASON="$1"
  printf '%s\n' "{\"hookSpecificOutput\":{\"hookEventName\":\"PreToolUse\",\"permissionDecision\":\"ask\",\"permissionDecisionReason\":\"$REASON\"}}"
  echo "BLOCKED: $REASON" >&2
  exit 2
}

for pattern in "${DANGEROUS_PATTERNS[@]}"; do
  if echo "$SCAN_COMMAND" | grep -qE "$pattern"; then
    emit_dangerous_decision "Dangerous command pattern detected; it could cause irreversible damage. UKit defers this to a human decision."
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
      emit_dangerous_decision "Unsafe delete target detected; recursive force-delete could cause irreversible damage. UKit defers this to a human decision."
    else
      emit_dangerous_decision "Recursive force-delete outside safe cleanup targets (dist/build/coverage/.next/.nuxt/.turbo/tmp/.cache/node_modules) is destructive. UKit defers this to a human decision."
    fi
  fi
fi

exit 0
