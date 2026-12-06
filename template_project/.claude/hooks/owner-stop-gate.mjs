// owner-stop-gate.mjs — PreToolUse chain step (in-proc `runHook(ctx)`), wired on the catch-all `.*` matcher.
//
// While an owner STOP stands on a session (route state `ownerControl.kind === 'stop'`), NO new tool, shell command,
// edit, MCP call or subagent may start for that session or for a subagent it delegated. Matching is by the shared
// dispatch point (every tool name), not a tool list, so a new or renamed tool cannot slip past it.
//
// Scope, stated honestly:
//   * It prevents NEW starts. It cannot cancel an operation that is already running — that is the host's `session_stop`.
//   * Session-bound: an independent session in the same repo has its own route record and is never affected.
//   * The STOP never expires; only a genuine owner prompt (the router) lifts it. Quoted/hook-shaped text cannot.
//   * Denying is terminal for the call and creates no continuation: the Stop lanes already release on a standing STOP.
//   * Codex exposes no hook surface, so nothing here runs there (advisory-only engine; see manifests/hostCapabilities.yaml).
// Fail-open on an internal fault (a broken advisory step must not wedge the session); the omp bridge applies the same
// check in-process at its own `tool_call` / `before_subagent_spawn` handlers.

import { ownerStopGovernsStart } from '../ukit/runtime/execution-ledger.mjs';

export const hookFailClosed = false;

export const OWNER_STOP_REASON = 'Owner STOP is in effect for this session: no new tool, shell command, edit or subagent may start until the owner sends a new request. Do not retry; report the stop and wait.';

export async function runHook(ctx) {
  try {
    const payload = ctx?.payload || {};
    const env = ctx?.env || {};
    // Owner STOP governs new starts only. A Stop-family (or any other non-PreToolUse) event is never refused here.
    const event = payload.hook_event_name;
    if (event && event !== 'PreToolUse') return { code: 0, stdout: '', stderr: '' };
    // Bounded by the chain runner's per-step deadline (ctx.deadlineMs); a slow read fails open rather than wedge the call.
    const deadlineMs = Number(ctx?.deadlineMs) > 0 ? Number(ctx.deadlineMs) : 4000;
    const root = env.CLAUDE_PROJECT_DIR || ctx?.projectRoot || process.cwd();
    const ids = [payload.session_id, payload.sessionId, payload.ukit_parent_session_id];
    const stopped = await Promise.race([ownerStopGovernsStart(root, ids), new Promise((resolve) => setTimeout(() => resolve(false), Math.max(500, deadlineMs - 500)).unref())]);
    if (!stopped) return { code: 0, stdout: '', stderr: '' };
    const inChain = Boolean(env.UKIT_HOOK_CHAIN_RUNNER);
    return {
      code: inChain ? 2 : 0,
      stdout: `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: OWNER_STOP_REASON } })}\n`,
      stderr: `BLOCKED: ${OWNER_STOP_REASON}\n`,
    };
  } catch {
    return { code: 0, stdout: '', stderr: '' };
  }
}
