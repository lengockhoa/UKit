#!/bin/bash
# PreToolUse hook: prevent stale/ambiguous risky Edit specs and whole-file risky Write.
# Matched on: Edit|Write

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh"
trap ukit_cleanup_hook_input EXIT
# Bounded stdin (H01): stage before anything reads it; the shell var is capped.
ukit_stage_hook_input 2097152 truncate || exit 0
INPUT="$(cat "$UKIT_INPUT_FILE")"
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$(pwd)}"
SCRIPT="$PROJECT_ROOT/.claude/ukit/index/stale-spec-check.mjs"

if [ ! -f "$SCRIPT" ]; then
  exit 0
fi

# Worktree early-exit: when the tool call is scoped to a disposable .worktrees/task-*
# tree, skip the stale-spec check entirely. Reads tool_input.file_path /
# tool_input.path / tool_input.command (never tool_input.pattern). Skips only when
# ".worktrees/" starts a path component. Fails OPEN: any parse problem, missing field,
# or node error falls through to the normal check below.
# Pure-bash pre-check first: the node guard can only ever match when the literal
# ".worktrees/" substring is present, so this case is a strict superset and avoids
# paying the node spawn cost on the far more common non-worktree call.
case "$INPUT" in
  *".worktrees/"*)
    if printf '%s' "$INPUT" | node -e '
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || 3000;
setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();
const chunks = [];
process.stdin.on("data", (c) => chunks.push(c));
process.stdin.on("end", () => {
  try {
    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    const toolInput = (payload && typeof payload === "object" && payload.tool_input
      && typeof payload.tool_input === "object") ? payload.tool_input : {};
    const candidates = [toolInput.file_path, toolInput.path, toolInput.command];
    const QMARKS = String.fromCharCode(34, 39, 96);
    const worktreeComponent = new RegExp("(^|[\\/\\s=" + QMARKS + "])\\.worktrees/");
    process.exit(candidates.some((v) => typeof v === "string" && worktreeComponent.test(v)) ? 0 : 1);
  } catch {
    process.exit(1);
  }
});
' >/dev/null 2>&1; then
      exit 0
    fi
    ;;
esac

printf '%s' "$INPUT" | UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-3000}" node "$SCRIPT"
