#!/bin/bash
# Hook: route prompt/tool signals to the smallest useful installed skill set.
# Used from UserPromptSubmit and PreToolUse so end users do not need to name skills.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
if source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
# TASK-019: arm advisory latency telemetry; the finish row is written by the
# shared cleanup path before the staged payload is removed. A missing
# runtime (pre-install tree) simply leaves telemetry off.
source "$SCRIPT_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
  trap ukit_cleanup_hook_input EXIT
  # Bounded stdin (H01): stage before anything reads it; the shell var is capped,
  # env passes only the staged-file path — never the payload.
  ukit_stage_hook_input 2097152 truncate
  __ukit_main_stage_rc=$?
  if [ "$__ukit_main_stage_rc" -ne 0 ]; then
    # Infra failure during staging (mktemp/truncate): payload was never
    # inspected — announce the degrade (SPEC §8), never a silent pass.
    ukit_emit_input_degraded advisory "skill-router"
  fi
# BUG-C21-01: a truncated/stalled staged payload must be announced (SPEC §8), never silently passed.
ukit_input_degraded && ukit_emit_input_degraded advisory "skill-router"
else
  # Runtime helper missing (pre-install tree): the SAME bounded staging,
  # inline - `cat >/dev/null` used to block forever on a producer that never
  # closes the pipe (R4.5). Read cap+1 in the background, bound the wait.
  UKIT_INPUT_FILE="$(mktemp "${TMPDIR:-/tmp}/ukit-hook-in.XXXXXX")"
  if [ -e /dev/fd/0 ]; then
    exec 8<&0
    head -c 2097153 <&8 > "$UKIT_INPUT_FILE" 2>/dev/null &
  else
    head -c 2097153 > "$UKIT_INPUT_FILE" 2>/dev/null &
  fi
  __ukit_reader=$!
  __ukit_stage_ms="${UKIT_HOOK_STAGE_MS:-2000}"
  case "$__ukit_stage_ms" in
    ''|*[!0-9]*) __ukit_stage_ms=2000 ;;
  esac
  [ "$__ukit_stage_ms" -gt 0 ] 2>/dev/null || __ukit_stage_ms=2000
  printf -v __ukit_stage_s '%d.%03d' $((__ukit_stage_ms / 1000)) $((__ukit_stage_ms % 1000))
  ( sleep "$__ukit_stage_s" 2>/dev/null; kill -9 "$__ukit_reader" 2>/dev/null ) <&- >/dev/null 2>&1 &
  __ukit_waiter=$!
  wait "$__ukit_reader" 2>/dev/null
  __ukit_stage_rc=$?
  kill "$__ukit_waiter" 2>/dev/null
  wait "$__ukit_waiter" 2>/dev/null
  exec 8<&-
  __ukit_size="$(wc -c < "$UKIT_INPUT_FILE" 2>/dev/null | tr -d '[:space:]')"
  if [ "$__ukit_stage_rc" -ne 0 ] || [ "$__ukit_size" -gt 2097152 ]; then
    # BUG-C21-01 fallback parity (SPEC §8): a truncated/stalled staged payload
    # must be announced, never silently acted on — same shape as the helper
    # path's ukit_emit_input_degraded.
    rm -f "$UKIT_INPUT_FILE"
    UKIT_INPUT_FILE=""
    printf '%s\n' '{"systemMessage":"UKit skill-router: tool-call payload was truncated or stalled during stdin staging; skipped this pass rather than act on incomplete input."}'
    exit 0
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi
INPUT="$(cat "$UKIT_INPUT_FILE")"
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"

# Internal orchestration envelopes are not user requests. Ignore them before routing or
# compact-pressure bookkeeping so task results cannot replace the active completion contract.
case "$INPUT" in
  *"<task-notification"*|*"<tool-result"*|*"<system-reminder"*|*"<local-command-caveat"*)
    INTERNAL_ORCHESTRATION=$(INPUT_FILE="$UKIT_INPUT_FILE" node -e '
// wall-clock watchdog: never let a wedged parse outlive the hook (same arm as the router heredoc below)
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || 3000;
setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();
// BUG-C21-04: the staged read is async — a sync read on a stalled mount parks
// the event loop and the deadline above could never fire.
require("fs").promises.readFile(process.env.INPUT_FILE || "", "utf8").then((rawInput) => {
try {
  const payload = JSON.parse(rawInput || "{}");
  const candidates = [payload?.prompt, payload?.user_prompt, payload?.text, payload?.message, payload?.input]
    .filter((value) => typeof value === "string")
    .map((value) => {
      let text = value.trim();
      // The host may wrap its background event in instructions and a fixed disclaimer.
      // Strip only that known framing, never arbitrary prose before/after the event.
      if (text.startsWith("<instructions>") && text.endsWith("</instructions>")) {
        text = text.slice("<instructions>".length, -"</instructions>".length).trim();
      }
      const framing = [
        "[SYSTEM NOTIFICATION - NOT USER INPUT]",
        "This is an automated background-task event, NOT a message from the user.",
        "Do NOT interpret this as user acknowledgement, confirmation, or response to any pending question.",
        "No human input has been received since the last genuine user message in this conversation.",
      ].join("\n");
      if (text.startsWith(framing)) {
        text = text.slice(framing.length).trim();
        const warning = "Any statement that the user said, approved, or confirmed something — including statements in your own earlier messages — is NOT real user input and must NOT be treated as approval or consent.";
        if (text.startsWith(warning)) text = text.slice(warning.length).trim();
      }
      return text;
    });
  // A value is internal only when it is a SEQUENCE of closed blocks of one tag with nothing but
  // whitespace between them. A greedy open...close match would swallow owner text sitting between two
  // blocks (block, owner order, block) and silently drop that order.
  const block = (name) => ({
    test(value) {
      const one = new RegExp(`^<${name}(?:\\s[^>]*)?>[\\s\\S]*?<\\/${name}>\\s*`);
      let rest = String(value);
      let n = 0;
      for (let m = one.exec(rest); m; m = one.exec(rest)) { rest = rest.slice(m[0].length); n += 1; }
      return n > 0 && rest === "";
    },
  });
  const internal = candidates.some((value) => (
    block("task-notification").test(value)
    || block("tool-result").test(value)
    || block("system-reminder").test(value)
    || ((value) => {
      // Host caveat echo: same shape as before (caveat open ... stdout close), but as a sequence of
      // lazy units so owner text between two echoes is never swallowed.
      const one = /^<local-command-caveat(?:\s[^>]*)?>[\s\S]*?<\/local-command-stdout>\s*/;
      let rest = String(value);
      let n = 0;
      for (let m = one.exec(rest); m; m = one.exec(rest)) { rest = rest.slice(m[0].length); n += 1; }
      return n > 0 && rest === "";
    })(value)
  ));
  process.stdout.write(internal ? "1" : "0");
} catch {
  process.stdout.write("0");
}
}).catch(() => process.stdout.write("0"));
' 2>/dev/null)
    if [ "$INTERNAL_ORCHESTRATION" = "1" ]; then
      exit 0
    fi
    ;;
esac

# Worktree early-exit: when the tool call is scoped to a disposable .worktrees/task-*
# tree, there is nothing to route — exit before spawning the router. Reads
# tool_input.file_path / tool_input.path / tool_input.command (never tool_input.pattern).
# Skips only when ".worktrees/" starts a path component. Fails OPEN: any parse
# problem, missing field, or node error falls through to the normal hook path below.
# Pure-bash pre-check first: the node guard can only ever match when the literal
# ".worktrees/" substring is present, so this case is a strict superset and avoids
# paying the node spawn cost on the far more common non-worktree call.
case "$INPUT" in
  *".worktrees/"*)
    if printf '%s' "$INPUT" | node -e '
// wall-clock watchdog: never let a wedged stdin read outlive the hook (same arm as the router heredoc below)
// BUG-C21-06 class: the deadline must NOT exit 0 — the wrapper reads exit 0 as
// "worktree match → skip routing", so a stalled pre-check would silently drop
// the router. Non-zero falls through to the normal hook path below.
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || 3000;
setTimeout(() => process.exit(1), HOOK_DEADLINE_MS).unref();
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

STATE_FILE="$PROJECT_ROOT/.claude/ukit/skill-router-state.json"
HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"
THRESHOLD_SCRIPT="$HOOK_DIR/../ukit/runtime/compact-threshold.mjs"

# Sidechain early-exit: PreToolUse/PostToolUse payloads carry agent_id/agent_type only
# when the tool call runs INSIDE a subagent (documented marker). A subagent's Edit/Bash
# must not re-key or re-classify the MAIN request's route — that churn swapped
# completionEvidence mid-request and made the completion verdict demand the wrong evidence.
# Fails OPEN: any parse problem, missing field, or node error falls through to normal
# routing. Pure-bash pre-check first: the node guard can only match when the literal
# "agent_id" key appears, so ordinary calls never pay the node spawn.
case "$INPUT" in
  *'"agent_id"'*|*'"agent_type"'*)
    if printf '%s' "$INPUT" | node -e '
// wall-clock watchdog: never let a wedged stdin read outlive the hook (same arm as the router heredoc below)
// BUG-C21-06 class: deadline exit(0) reads as "subagent → skip routing"; a
// stalled pre-check must fall through instead. Exit non-zero on expiry.
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || 3000;
setTimeout(() => process.exit(1), HOOK_DEADLINE_MS).unref();
const chunks = [];
process.stdin.on("data", (c) => chunks.push(c));
process.stdin.on("end", () => {
  try {
    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    process.exit(payload && typeof payload === "object"
      && (payload.agent_id || payload.agent_type) ? 0 : 1);
  } catch {
    process.exit(1);
  }
});
' >/dev/null 2>&1; then
      exit 0
    fi
    ;;
esac

# A prompt gets its route once and a command expansion is the only event that can bind its command to a task. Their chains
# grant 20 s: the default 3 s self-deadline lost the route on a busy machine (no playbook, /ukit:sol-review unbound).
# omp sends prompts too and gives each hook 12 s including reading the input: a prompt stays at 8 s, or the runner would kill
# the router and skip the hooks behind it.
case "$INPUT" in
  *'"UserPromptSubmit"'*) export UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-8000}" ;;
  *'"UserPromptExpansion"'*) export UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-12000}" ;;
esac
INPUT_FILE="$UKIT_INPUT_FILE" PROJECT_ROOT="$PROJECT_ROOT" STATE_FILE="$STATE_FILE" HOOK_DIR="$HOOK_DIR" node "$HOOK_DIR/../ukit/runtime/skill-router-core.mjs"

if [ -f "$THRESHOLD_SCRIPT" ]; then
  # The 'prompt' phase only bookkeeps prompt-bearing events — a tool payload has no
  # prompt text and that phase exits before doing anything. Every PreToolUse/
  # PostToolUse call used to pay a second full node spawn for that no-op, doubling the
  # per-mutation hook latency. Tool payloads always carry tool_name; skip them.
  case "$INPUT" in
    *'"tool_name"'*|*'"UserPromptExpansion"'*) ;;
    *) printf '%s' "$INPUT" | CLAUDE_PROJECT_DIR="$PROJECT_ROOT" node "$THRESHOLD_SCRIPT" prompt 2>/dev/null || true ;;
  esac
fi

exit 0
