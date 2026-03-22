#!/bin/bash
# PreCompact hook: Re-inject critical context before compaction

cat <<'EOF'
=== PROJECT CONTEXT (post-compaction) ===
- Trivial tasks (color, label, typo) → act directly, no doc reads
- Non-trivial → read docs/MEMORY.md + docs/PROJECT.md
- Use yarn. Reuse existing code. Run tests after code changes.
=== END ===
EOF

exit 0
