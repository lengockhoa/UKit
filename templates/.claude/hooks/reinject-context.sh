#!/bin/bash
# PreCompact hook: Re-inject critical context before compaction

cat <<'EOF'
=== PROJECT CONTEXT (post-compaction) ===
- Trivial tasks (color, label, typo) → act directly, no doc reads
- Simple → read docs/MEMORY.md only
- Non-trivial → read docs/MEMORY.md + docs/PROJECT.md + docs/CODE_MAP.md
- Read docs/WORKLOG.md only when continuing/debugging
- If low confidence or high-risk area, escalate analysis or ask 1 clarify question
- Use yarn. Reuse existing code. Run tests after code changes.
=== END ===
EOF

exit 0
