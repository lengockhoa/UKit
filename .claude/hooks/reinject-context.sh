#!/bin/bash
# PreCompact hook: Re-inject critical project context before compaction
# This ensures project conventions survive context window compaction

PROJECT_DIR="${CLAUDE_PROJECT_DIR:-.}"

cat <<'EOF'
=== CRITICAL PROJECT CONTEXT (re-injected after compaction) ===

BEFORE making any changes:
1. Read docs/MEMORY.md for project decisions and state
2. Read docs/PROJECT.md for architecture and rules
3. Log significant actions in docs/WORKLOG.md

QUALITY RULES:
- Always run tests (vitest run) after code changes
- Never modify protected files (.env, lock files, .git/)
- Use yarn, not npm
- Keep code simple — no over-engineering
- Check for existing patterns before creating new abstractions

=== END CONTEXT ===
EOF

exit 0
