#!/bin/bash
# Thin call of the shared renderer for settings that still name this file; the shipped SessionStart
# chain and the omp bridge run project-important.mjs, which needs no bash. ADVISORY ONLY — always exit 0.
# The SessionStart payload is not used, so stdin is never read (a producer that never closes it cannot
# hold this hook open).

PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
SCRIPT="$PROJECT_ROOT/.claude/ukit/runtime/project-important.mjs"
UNREADABLE_WARNING='[UKit] PROJECT_IMPORTANT.md was not injected: the file could not be read. Run `ukit doctor`.'

if [ ! -f "$SCRIPT" ]; then
  printf '%s\n' "$UNREADABLE_WARNING"
  exit 0
fi

# The wrapped runtime self-arms on UKIT_HOOK_DEADLINE_MS (SCRIPT_ARM/EXIT_ARM),
# so a wedged read exits 0 inside the deadline instead of orphaning a node child.
OUTPUT=$(UKIT_PROJECT_ROOT="$PROJECT_ROOT" UKIT_HARNESS=claude-code UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-3000}" node "$SCRIPT" </dev/null 2>/dev/null)
STATUS=$?

if [ "$STATUS" -ne 0 ] || [ -z "$OUTPUT" ]; then
  printf '%s\n' "$UNREADABLE_WARNING"
  exit 0
fi

printf '%s\n' "$OUTPUT"
exit 0
