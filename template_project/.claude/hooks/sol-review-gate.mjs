// sol-review-gate.mjs — in-proc chain step for `/ukit:sol-review` (see docs/plans/SOL_REVIEW_DESIGN.md).
//  * UserPromptExpansion: preflight + activation for the slash command. Failure blocks BEFORE any state write and
//    leaves a bounded automatic retry (next owner turn) — the owner never retypes the command.
//  * UserPromptSubmit: the same activation for a plain-words request ("cho Sol review …", "nhờ Sol phản biện") and for
//    that automatic retry. Never blocks the owner's prompt: plain-text context only, skill-router still runs.
//  * PreToolUse: codex-rescue subagent denied unless the owner typed a /codex: command; source edits denied until Sol
//    approves the plan. An unbound activation binds itself to the verified live task (owner STOP wins).
//  * UserPromptSubmit (all engines): a plain-words answer resolves the session's pending owner-only confirmation once.
//  * SessionStart: remember the main-session model; after compact/resume remind a pending owner confirmation.
// Sol review never asks the owner to confirm or retype: inside the scope the owner gave, UKit continues by itself.
// Fail-open on internal faults.

import fs from 'node:fs';
import path from 'node:path';
import { isSourceTarget } from './delegation-gate.mjs';
import {
  readSolReviewConfig, preflight, writeActivation, bindActivation, reattachActivation, claimExpansion, releaseClaim, revokeActivation, ownerStopSince, recordSessionModel, planApprovedFor, activeFor, readSolState,
  naturalSolReviewRequest, isSolReviewPrompt, writeTurnMarker, turnMarkerSeen, readRetryIntent, writeRetryIntent, clearRetryIntent,
} from '../ukit/runtime/sol-review.mjs';
import { readPendingConfirmation, resolveConfirmation, cancelConfirmation, renderProposal } from '../ukit/runtime/pending-confirmation.mjs';

export const hookFailClosed = false;

const PASS = { code: 0, stdout: '', stderr: '' };
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

function seg(v) { return String(v || 'default').trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default'; }

function liveTask(root, sessionId) {
  if (!sessionId) return null;
  try {
    const r = JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'cache', 'route-state', `${seg(sessionId)}.json`), 'utf8'));
    const sid = r.sessionId || r.session_id;
    if (r.taskInstanceId && sid === sessionId && r.engine === 'claude' && !r.routePublicationIncomplete) return r.taskInstanceId; // an omp-written route is never this Claude session's
  } catch { /* none */ }
  return null;
}

// This session's last explicit owner prompt (router state), used as the goal when a request names none.
function lastOwnerPrompt(root, sessionId) {
  try {
    const st = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
    if (st?.sessionId !== sessionId) return '';
    const t = String(st.routingContext?.lastExplicitUserPromptText || '').trim();
    return t && !isSolReviewPrompt(t) && !naturalSolReviewRequest(t) ? t.slice(0, 4000) : '';
  } catch { return ''; }
}

const isOtherHarness = (payload, env) => payload?.ukit_harness === 'omp' || ['omp', 'codex'].includes(String(env.UKIT_HARNESS || '').toLowerCase());

const activeText = (d, sid, how) => [
  `[ukit sol-review ACTIVE]${how ? ` (${how})` : ''} Reviewer: ${d.reviewerModel} (read-only, effort ${d.effort}${d.effortNote ? `; ${d.effortNote}` : ''}). Roles: main session (${d.mainModel || 'owner model'}) orchestrates, Sonnet feature-implementer implements, Sol reviews.`,
  `Protocol: 1) write the plan to a file; 2) run \`node .claude/ukit/runtime/sol-review.mjs plan --session ${sid} --plan-file <f>\`; 3) edit source ONLY after verdict ĐỒNG Ý (PHẢN BIỆN -> a learning exchange, not a debate: answer every finding via --counter-file — adopt what improves the result, decline with evidence what does not — then rerun; rounds bounded by solReview.maxRounds; at the cap YOU decide: DECISION_PENDING -> record your decision per finding, PRIMARY_DECISION -> proceed; never ask the owner to break a tie); 4) delegate implementation to the Sonnet feature-implementer; 5) run \`node .claude/ukit/runtime/sol-review.mjs final --session ${sid}\`; 6) done only after ĐẠT for the current diff (any later change needs a new final review). Rounds run automatically: never ask the owner to confirm a round or retype a command.`,
].join('\n');

// Claim → bounded preflight → commit (reattach the live task, or a new activation) → post-commit STOP check.
// Returns { ok:true, details, reattached } or { ok:false, message, code }.
async function activate({ root, sid, payload, env, goal, deadlineMs, afterCommit }) {
  const claim = claimExpansion(root, { sessionId: sid });
  const pf = await Promise.race([
    preflight({ projectRoot: root, payload, env, probe: true }),
    new Promise((resolve) => setTimeout(() => resolve({ ok: false, code: 'timeout', message: 'Preflight Sol review quá thời gian (CLI/gateway không phản hồi kịp) — UKit tự thử lại ở lượt sau.' }), Math.max(1000, deadlineMs - 1000)).unref()),
  ]);
  if (!pf.ok) { releaseClaim(root, { sessionId: sid, claim }); return { ok: false, message: pf.message, code: pf.code || 'preflight' }; }
  const liveNow = liveTask(root, sid);
  if (!goal && !liveNow) { releaseClaim(root, { sessionId: sid, claim }); return { ok: false, code: 'no-goal', message: 'no-goal' }; }
  const prevActive = readSolState(root, sid)?.activeTaskId ?? null;
  let committed; let reattachedId = null;
  if (!goal && liveNow) {
    committed = reattachActivation(root, { sessionId: sid, taskInstanceId: liveNow, claim });
    if (committed) reattachedId = liveNow;
    else {
      // The live task cannot be reattached (no Sol record yet, or cancelled): fresh activation, bound to it.
      committed = writeActivation(root, { sessionId: sid, goal: '', details: pf.details, claim });
      if (committed) bindActivation(root, { sessionId: sid, taskInstanceId: liveNow });
    }
  } else {
    committed = writeActivation(root, { sessionId: sid, goal, details: pf.details, claim });
  }
  if (!committed) return { ok: false, code: 'superseded', message: 'superseded' };
  if (typeof afterCommit === 'function') { try { afterCommit(); } catch { /* test seam */ } } // test-only seam; no-op in production
  if (ownerStopSince(root, sid, claim.at)) {
    revokeActivation(root, { sessionId: sid, claim, restoreTaskId: prevActive, reattachedId });
    return { ok: false, code: 'owner-stop', message: 'owner-stop' };
  }
  return { ok: true, details: pf.details, reattached: Boolean(reattachedId) };
}

const confirmationMessage = (status, p) => (status === 'confirmed' ? `Owner xác nhận đề xuất "${p.summary}": thực hiện bước đó qua luồng chính thức và tiếp tục cùng task (giữ tiến độ, ledger, plan).`
  : status === 'declined' ? `Owner từ chối bước "${p.summary}": dừng bước đó, lưu tiến độ (docs/STATUS.md/mission), chờ hướng mới; không hỏi lại.`
    : status === 'expired' ? `Đề xuất "${p.summary}" đã hết hạn: KHÔNG thực hiện; báo owner là đề xuất đã hết hạn.`
      : status === 'wrong-task' ? `Câu trả lời không áp dụng cho đề xuất "${p.summary}" (task đã đổi): KHÔNG thực hiện bước đó.`
        : null);

async function confirmationTurn(root, sid, payload, prompt) {
  try {
    if (!fs.existsSync(path.join(root, '.ukit', 'storage', 'confirmations')) || !prompt) return null; // fast path
    if (String(payload.ukit_prompt_origin || '').toLowerCase() === 'system') return null;
    const p = readPendingConfirmation(root, sid);
    if (!p) return null;
    const pi = await import('../ukit/index/publication-intent.mjs');
    if (pi.classifyOwnerControl(prompt).kind === 'stop' || payload.ukit_owner_input === 'contains-stop') {
      cancelConfirmation({ projectRoot: root, sessionId: sid, reason: 'owner-stop' });
      return null; // STOP is handled by the router; the proposal is simply gone
    }
    const res = resolveConfirmation({ projectRoot: root, sessionId: sid, taskInstanceId: routeTaskAnyEngine(root, sid), reply: prompt });
    const msg = confirmationMessage(res.status, p);
    return msg ? `[ukit-confirm ${p.id}] ${msg}` : null;
  } catch { return null; }
}

// The live task of this session's route regardless of engine (confirmations work on Claude Code, Codex and omp).
function routeTaskAnyEngine(root, sessionId) {
  try {
    const r = JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'cache', 'route-state', `${seg(sessionId)}.json`), 'utf8'));
    return (r.sessionId || r.session_id) === sessionId && r.taskInstanceId && !r.routePublicationIncomplete ? r.taskInstanceId : null;
  } catch { return null; }
}

const ctxOut = (text) => ({ code: 0, stdout: `${text}\n`, stderr: '' });

function block(env, event, reason) {
  const inChain = Boolean(env.UKIT_HOOK_CHAIN_RUNNER);
  if (event === 'PreToolUse') {
    return {
      code: inChain ? 2 : 0,
      stdout: `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } })}\n`,
      stderr: `BLOCKED: ${reason}\n`,
    };
  }
  // A top-level `decision` at exit 0 does not stop the chain (skill-router would still run), and the
  // --emit-verdict runner withholds UKIT_HOOK_CHAIN_RUNNER, so prompt-level blocks always exit 2
  // (Claude Code's documented blocking exit for UserPromptExpansion; reason travels on stderr).
  return { code: 2, stdout: `${JSON.stringify({ decision: 'block', reason })}\n`, stderr: `${reason}\n` };
}

function lastOwnerPromptIsCodexCommand(transcriptPath) {
  try {
    const lines = fs.readFileSync(transcriptPath, 'utf8').split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].trim()) continue;
      let e; try { e = JSON.parse(lines[i]); } catch { continue; }
      if (e?.type !== 'user' || e.isSidechain) continue;
      const c = e.message?.content;
      let text = null;
      if (typeof c === 'string') text = c;
      else if (Array.isArray(c)) { const b = c.find((x) => x?.type === 'text' && typeof x.text === 'string'); text = b ? b.text : null; }
      if (text === null) continue; // tool_result entries
      return text.includes('<command-name>/codex:') || /^\s*\/codex:/.test(text);
    }
  } catch { /* none */ }
  return false;
}

export async function runHook(ctx) {
  try {
    const payload = ctx?.payload || {};
    const env = ctx?.env || {};
    const root = env.CLAUDE_PROJECT_DIR || ctx?.projectRoot || process.cwd();
    const event = payload.hook_event_name;
    const sid = payload.session_id || payload.sessionId;

    if (event === 'SessionStart') {
      if (payload.model && sid) recordSessionModel(root, sid, typeof payload.model === 'string' ? payload.model : payload.model?.id || payload.model?.name);
      if (sid && ['compact', 'resume'].includes(String(payload.source || ''))) {
        const p = readPendingConfirmation(root, sid);
        if (p && Date.now() <= Number(p.expiresAt)) return ctxOut(`[ukit-confirm] Owner decision still pending: ${renderProposal(p)} The owner answers in plain words (Có/OK/đồng ý or Không/thôi); keep the rest of the task moving.`);
      }
      return PASS;
    }

    if (event === 'UserPromptExpansion') {
      if (payload.expansion_type !== 'slash_command' || !/^(ukit:)?sol-review$/.test(String(payload.command_name || ''))) return PASS;
      const cfg = readSolReviewConfig(root);
      if (!cfg.enabled) return block(env, event, 'Sol review đang tắt (`solReview.enabled=false`). Gửi prompt thường để chạy theo default của UKit.');
      if (!sid) return block(env, event, 'Sol review cần session id của host (không xác định được session) — gửi prompt thường để chạy theo default của UKit.');
      let args = String(payload.command_args ?? '').trim();
      const deadlineMs = Number(ctx?.deadlineMs) > 0 ? Number(ctx.deadlineMs) : 30000;
      // No goal and no live task: the owner's last request in this session is the goal (no retype, no question).
      let fallback = false;
      if (!args && !liveTask(root, sid)) { args = lastOwnerPrompt(root, sid); fallback = Boolean(args); }
      if (!args && !liveTask(root, sid)) {
        writeRetryIntent(root, { sessionId: sid, needGoal: true, code: 'no-goal' });
        return block(env, event, 'Sol review đã sẵn sàng nhưng chưa có mục tiêu: cứ gửi yêu cầu bằng một tin nhắn bình thường — UKit tự bật Sol review cho yêu cầu đó.');
      }
      const r = await activate({ root, sid, payload, env, goal: args, deadlineMs, afterCommit: ctx?.afterCommit });
      if (!r.ok) {
        if (r.code === 'owner-stop') return block(env, event, 'Bạn đã dừng (STOP) trong lúc Sol review đang kích hoạt: Sol review không được bật.');
        if (r.code === 'superseded') return block(env, event, 'Yêu cầu Sol review mới hơn (hoặc STOP/cancel) đã thay thế lệnh này — yêu cầu mới hơn được áp dụng, không cần làm gì thêm.');
        if (r.code === 'no-goal') {
          writeRetryIntent(root, { sessionId: sid, needGoal: true, code: 'no-goal' });
          return block(env, event, 'Sol review đã sẵn sàng nhưng chưa có mục tiêu: cứ gửi yêu cầu bằng một tin nhắn bình thường — UKit tự bật Sol review cho yêu cầu đó.');
        }
        if (r.code !== 'not-claude-code') writeRetryIntent(root, { sessionId: sid, goal: args, code: r.code });
        return block(env, event, r.message);
      }
      clearRetryIntent(root, sid);
      // Plain-text context, NOT hookSpecificOutput: the --emit-verdict chain runner treats a clean
      // hookSpecificOutput as the chain's verdict and would stop before skill-router mints/binds the task.
      return ctxOut(activeText(r.details, sid, fallback ? `goal = your last request: ${args.slice(0, 160)}` : ''));
    }

    if (event === 'UserPromptSubmit') {
      if (payload.tool_name || !sid) return PASS;
      const prompt = String(payload.prompt ?? '').trim();
      // Owner-only confirmation (all engines): a plain-words answer resolves the session's single pending proposal
      // once; an owner STOP cancels it. Sol review never creates proposals.
      const confirmText = await confirmationTurn(root, sid, payload, prompt);
      if (confirmText) return ctxOut(confirmText);
      if (isOtherHarness(payload, env)) return PASS; // Sol review is Claude-Code-only
      if (!prompt || isSolReviewPrompt(prompt)) return PASS; // the slash command activates at UserPromptExpansion
      const nl = naturalSolReviewRequest(prompt);
      const retry = nl ? null : readRetryIntent(root, sid);
      if (!nl && !retry) return PASS; // fast path: an ordinary prompt with nothing to retry
      if (!readSolReviewConfig(root).enabled) return PASS;
      if (retry) {
        // An owner STOP drops the automatic retry (STOP always wins); never retried on a system-injected prompt.
        if (String(payload.ukit_prompt_origin || '').toLowerCase() === 'system') return PASS;
        try {
          const pi = await import('../ukit/index/publication-intent.mjs');
          if (pi.classifyOwnerControl(prompt).kind === 'stop') { clearRetryIntent(root, sid); return PASS; }
        } catch { /* classifier unavailable: continue */ }
      }
      if (turnMarkerSeen(root, { sessionId: sid, prompt })) return PASS; // duplicate delivery of the same prompt: once
      const live = liveTask(root, sid);
      const open = live ? activeFor(root, sid, live) : null;
      if (retry && open && open.final?.verdict !== 'ĐẠT') { clearRetryIntent(root, sid); return PASS; } // already active
      let goal = ''; let kind = 'activate';
      if (nl) {
        goal = nl.goal;
        if (!goal) {
          if (open || live) kind = 'continue'; // "cho Sol review" mid-task: review the live task itself
          else goal = lastOwnerPrompt(root, sid); // the router routes this goal and binds the activation to it
        }
      } else {
        goal = retry.goal || (retry.needGoal ? prompt : '');
        kind = goal ? 'bind' : 'continue'; // bind: this prompt routes as usual and the activation binds to its task
      }
      if (!goal && !live) {
        writeRetryIntent(root, { sessionId: sid, needGoal: true, code: 'no-goal' });
        return ctxOut('[ukit sol-review] The owner asked for a Sol review but no task/goal exists yet in this session: reply briefly that Sol review will start with their next request (any plain message) — do not ask them to type a command, path or fixed phrase.');
      }
      const deadlineMs = Number(ctx?.deadlineMs) > 0 ? Number(ctx.deadlineMs) : 30000;
      const r = await activate({ root, sid, payload, env, goal: kind === 'continue' && !goal ? '' : goal, deadlineMs, afterCommit: ctx?.afterCommit });
      if (!r.ok) {
        if (r.code === 'owner-stop' || r.code === 'superseded') return PASS;
        const rr = r.code === 'not-claude-code' ? null : writeRetryIntent(root, { sessionId: sid, goal, needGoal: !goal, code: r.code });
        const left = rr ? Math.max(0, 3 - rr.attempts) : 0;
        return ctxOut(`[ukit sol-review] Sol review could not start this turn: ${r.message === 'no-goal' ? 'no goal yet' : r.message} ${left ? `UKit retries automatically on the next owner turn (${left} attempt(s) left).` : 'Automatic retries are exhausted; report the cause.'} Continue the owner's task through the normal UKit flow now; never ask the owner to retype /ukit:sol-review or confirm.`);
      }
      clearRetryIntent(root, sid);
      // Marker for skill-router (next in this chain): activate = route the goal and bind; bind = route the prompt as
      // usual and bind; continue = the live task already carries the review (no new task).
      writeTurnMarker(root, { sessionId: sid, kind: goal ? kind : 'continue', goal, prompt });
      return ctxOut(activeText(r.details, sid, nl ? 'activated from your plain-words request' : 'automatic retry'));
    }

    if (event === 'PreToolUse') {
      const tool = payload.tool_name;
      const input = payload.tool_input || {};
      if ((tool === 'Agent' || tool === 'Task') && ['codex:codex-rescue', 'codex-rescue'].includes(input.subagent_type)) {
        if (payload.transcript_path && lastOwnerPromptIsCodexCommand(payload.transcript_path)) return PASS;
        return block(env, event, 'UKit default lane: Codex rescue chỉ chạy khi bạn gõ /codex:rescue.');
      }
      if (EDIT_TOOLS.has(tool)) {
        // An unverified route (missing, foreign engine, half-written) never switches the gate off: fall back to the
        // session's bound Sol task, so its plan approval is still enforced.
        const st = readSolState(root, sid);
        const bound = st?.activeTaskId && st.activeTaskId !== 'pending' ? st.activeTaskId : null;
        const target = input.file_path || input.notebook_path || input.path;
        // An activation the router could not bind (unverified/foreign/half-written route) fails CLOSED for source edits.
        if (st?.activeTaskId === 'pending' && st.tasks?.pending && !st.tasks.pending.cancelled) {
          if (!isSourceTarget(target, { projectRoot: root, cwd: payload.cwd || root })) return PASS;
          // Bind automatically to the verified live task (the owner already asked for Sol review); owner STOP wins.
          const liveNow = liveTask(root, sid);
          const since = Date.parse(st.tasks.pending.activatedAt || '') || 0;
          if (liveNow && !ownerStopSince(root, sid, since)) bindActivation(root, { sessionId: sid, taskInstanceId: liveNow });
          const st2 = readSolState(root, sid);
          if (st2?.activeTaskId === 'pending') return block(env, event, 'Sol review chưa gắn được vào task của phiên này (route chưa xác minh): UKit tự gắn ở lượt kế tiếp. Viết plan và chạy `node .claude/ukit/runtime/sol-review.mjs plan --session <sid> --plan-file <f>` trước khi sửa source; không yêu cầu owner gõ lại lệnh hay xác nhận.');
          if (planApprovedFor(root, sid, st2.activeTaskId)) return PASS;
          return block(env, event, 'Sol chưa ĐỒNG Ý plan hiện tại: chạy `node .claude/ukit/runtime/sol-review.mjs plan --session <sid> --plan-file <f>` và chỉ sửa source sau khi có ĐỒNG Ý.');
        }
        const task = liveTask(root, sid) || bound;
        if (!task || !activeFor(root, sid, task)) return PASS;
        if (!isSourceTarget(target, { projectRoot: root, cwd: payload.cwd || root })) return PASS;
        if (planApprovedFor(root, sid, task)) return PASS;
        return block(env, event, 'Sol chưa ĐỒNG Ý plan hiện tại: chạy `node .claude/ukit/runtime/sol-review.mjs plan --session <sid> --plan-file <f>` và chỉ sửa source sau khi có ĐỒNG Ý.');
      }
    }
    return PASS;
  } catch {
    return PASS;
  }
}
