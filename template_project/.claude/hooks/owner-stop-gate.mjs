// owner-stop-gate.mjs — PreToolUse chain step (in-proc `runHook(ctx)`), wired on the catch-all `.*` matcher.
//
// While an owner STOP stands on a session (route state `ownerControl.kind === 'stop'`), NO new tool, shell command,
// edit, MCP call or subagent may start for that session or for a subagent it delegated. Matching is by the shared
// dispatch point (every tool name), not a tool list, so a new or renamed tool cannot slip past it.
//
// The same step keeps the owner's narrower word: after "do not commit / push / tag / publish" a shell command that would
// do it is refused until a later owner message asks for it (mission/effect-ban.mjs). Any other command goes through.
//
// Scope, stated honestly:
//   * It prevents NEW starts. It cannot cancel an operation that is already running — that is the host's `session_stop`.
//   * The one exception ends work: the host's stop call for a job THIS session launched (owner-stop-cancel.mjs).
//   * Task-scoped: the STOP fences the whole mission (task). A session of the same mission is fenced too, even if its own route record holds no STOP;
//     a session outside the mission (an independent task in the same repo) has its own route record and is never affected.
//   * The STOP never expires; only a genuine owner prompt (the router) lifts it. Quoted/hook-shaped text cannot.
//   * Denying is terminal for the call and creates no continuation: the Stop lanes already release on a standing STOP.
//   * Codex exposes no hook surface, so nothing here runs there (advisory-only engine; see manifests/hostCapabilities.yaml).
// Failure semantics (decision, v4 acceptance matrix "Owner STOP at operation boundary"): owner STOP wins, but a session
// with no STOP must never be wedged. So the gate is deliberately NOT in the chain runner's FAIL_CLOSED_SCRIPTS (that set
// denies on any timeout/crash, even when no STOP state exists, and `hookFailClosed` stays false). Instead the gate is
// fail-closed ONLY when a STOP could exist: on a slow or throwing read it stats the per-session route-state file —
// ENOENT/no id => allow fast; file present => parse it synchronously and deny if it holds a STOP, or if it exists but
// cannot be read/parsed (existence of state with an unknowable verdict is treated as STOP). The omp bridge applies the
// same check in-process at its own `tool_call` / `before_subagent_spawn` handlers.

import fs from 'node:fs';
import path from 'node:path';
import { ownerStopGovernsStart } from '../ukit/runtime/execution-ledger.mjs';
import { stopsOwnJob } from '../ukit/runtime/owner-stop-cancel.mjs';

export const hookFailClosed = false;

export const OWNER_STOP_REASON = 'Owner STOP is in effect for this task: no new tool, shell command, edit or subagent may start until the owner sends a new request (only stopping a background job this session launched is allowed). Do not retry; report the stop and wait.';

// Indeterminate read: deny only when a stop-state file exists and is a STOP or unreadable. Never throws.
function stopStateMayExist(root, ids) {
  for (const raw of ids) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const file = path.join(root, '.ukit', 'storage', 'cache', 'route-state', `${raw.trim().replace(/[^A-Za-z0-9_.-]/g, '_')}.json`);
    try {
      fs.statSync(file);
    } catch {
      continue;
    }
    try {
      if (JSON.parse(fs.readFileSync(file, 'utf8'))?.ownerControl?.kind === 'stop') return true;
    } catch {
      return true;
    }
  }
  return false;
}

const deny = (env, reason) => ({
  code: env.UKIT_HOOK_CHAIN_RUNNER ? 2 : 0,
  stdout: `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } })}\n`,
  stderr: `BLOCKED: ${reason}\n`,
});

export async function runHook(ctx) {
  try {
    const payload = ctx?.payload || {};
    const env = ctx?.env || {};
    // Owner STOP governs new starts only. A Stop-family (or any other non-PreToolUse) event is never refused here.
    const event = payload.hook_event_name;
    if (event && event !== 'PreToolUse') return { code: 0, stdout: '', stderr: '' };
    // Bounded by the chain runner's per-step deadline (ctx.deadlineMs); a slow/failed read resolves via stopStateMayExist (see header).
    const deadlineMs = Number(ctx?.deadlineMs) > 0 ? Number(ctx.deadlineMs) : 4000;
    const root = env.CLAUDE_PROJECT_DIR || ctx?.projectRoot || process.cwd();
    const ids = [payload.session_id, payload.sessionId, payload.ukit_parent_session_id];
    const probe = typeof ctx?.stopProbe === 'function' ? ctx.stopProbe : ownerStopGovernsStart; // stopProbe: test seam
    const TIMED_OUT = Symbol('timeout');
    let stopped;
    try {
      stopped = await Promise.race([probe(root, ids), new Promise((resolve) => setTimeout(() => resolve(TIMED_OUT), Math.max(500, deadlineMs - 500)).unref())]);
    } catch {
      stopped = TIMED_OUT;
    }
    if (stopped === TIMED_OUT) stopped = stopStateMayExist(root, ids);
    // Single truth: a STOP recorded in the mission journal also blocks (OR with the route-state marker, fail-open).
    if (!stopped) {
      try {
        const plan = await import('../ukit/runtime/mission/plan.mjs');
        stopped = plan.missionOwnerStopFor(root, ids);
        const command = payload.tool_input?.command;
        const said = !stopped && typeof command === 'string' ? plan.ownerProhibits(root, ids, command, { transcriptPath: payload.transcript_path ?? payload.transcriptPath }) : null;
        if (said) return deny(env, said);
      } catch { stopped = false; }
    }
    if (!stopped) return { code: 0, stdout: '', stderr: '' };
    if (stopsOwnJob({ toolName: payload.tool_name, toolInput: payload.tool_input, transcriptPath: payload.transcript_path ?? payload.transcriptPath,
      delegated: Boolean(payload.agent_id || payload.ukit_parent_session_id) })) return { code: 0, stdout: '', stderr: '' };
    return deny(env, OWNER_STOP_REASON);
  } catch {
    return { code: 0, stdout: '', stderr: '' };
  }
}
