#!/bin/bash
# PreCompact hook: re-inject compact critical context before Claude compaction.
# Reads .claude/ukit/skill-router-state.json and surfaces compact hints such as Recent routed lane / policy=.

if [ -n "${CLAUDE_PROJECT_DIR}" ] && [ -d "${CLAUDE_PROJECT_DIR}" ]; then
  cd "${CLAUDE_PROJECT_DIR}"
fi

HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"
SCRIPT_PATH="$HOOK_DIR/../ukit/runtime/reinject-context.mjs"

if [ -f "$SCRIPT_PATH" ]; then
  UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-3000}" node "$SCRIPT_PATH"
  exit $?
fi

cat <<'FALLBACK'
=== PROJECT CONTEXT (post-compaction) ===
- Trivial: act directly; no doc reads.
- Simple: read docs/MEMORY.md; use context resolver for related files.
- Non-trivial: read docs/MEMORY.md + docs/PROJECT.md + docs/CODE_MAP.md.
- WORKLOG: read only for continuation/debugging.
- Auto-activate matching project-local skills from prompt + tool/file signals.
- Reuse existing code. Use yarn. Run tests after code changes.
- Scope-based verification: match verify effort to change scope.
- If a routed lane still needs `pull-indexed-context` or still has completion debt, treat that as internal continuation work, not a stopping point.
- Do not end with “done/applied/fixed” language while write/verification evidence is still missing unless a real blocker is found.
- If broad verification gets blocked by a Claude hook, follow the routed targeted order or ask for explicit full-suite confirmation.
=== END ===
FALLBACK
