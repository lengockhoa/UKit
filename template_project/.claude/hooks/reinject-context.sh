#!/bin/bash
# PreCompact hook: re-inject compact critical context before Claude compaction.
# Reads .claude/ukit/skill-router-state.json and surfaces compact hints such as Recent routed lane / policy=.

if [ -n "${CLAUDE_PROJECT_DIR}" ] && [ -d "${CLAUDE_PROJECT_DIR}" ]; then
  cd "${CLAUDE_PROJECT_DIR}"
fi

HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"
SCRIPT_PATH="$HOOK_DIR/../ukit/runtime/reinject-context.mjs"

# O1 (TASK-009): this hook stages no stdin (SPEC §14), so the shared cleanup path in
# hook-input.sh never runs for it and nothing here would ever be measured. Arm the
# no-staging start marker and finish it from this hook's own EXIT trap: arming costs
# one mktemp and reads no clock, and the single bounded `--finish` child is the
# telemetry process rather than a hook work step. A missing runtime (pre-install
# tree) leaves the flag unset — exactly as unmeasured as today — and the trap returns
# the status it captured, so the `exit $?` below still reaches the host unchanged.
# shellcheck source=/dev/null
source "$HOOK_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
if [ "${UKIT_TEL_ARMED:-}" = "1" ]; then
  ukit_hook_telemetry_arm
  __ukit_tel_finish() {
    local __ukit_tel_rc=$?
    if [ "${UKIT_TEL_ARMED:-}" = "1" ] && command -v ukit_hook_telemetry_finish >/dev/null 2>&1; then
      # The event travels per call — no staged envelope exists to carry it.
      UKIT_TEL_RC="$__ukit_tel_rc" UKIT_TEL_EVENT="PreCompact" ukit_hook_telemetry_finish
    fi
    return "$__ukit_tel_rc"
  }
  trap __ukit_tel_finish EXIT
fi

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
