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
import {
  readSolReviewConfig, preflight, writeActivation, bindActivation, reattachActivation, claimExpansion, releaseClaim, revokeActivation, ownerStopSince, recordSessionModel, activeFor, readSolState,
  naturalSolReviewRequest, isSolReviewPrompt, writeTurnMarker, turnMarkerSeen, readRetryIntent, writeRetryIntent, clearRetryIntent, adoptOpenTask, openReviewFindings,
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
  `[ukit sol-review ACTIVE — advisor mode]${how ? ` (${how})` : ''} Advisor: Sol ${d.reviewerModel} (read-only, effort ${d.effort}${d.effortNote ? `; ${d.effortNote}` : ''}). You (${d.mainModel || 'owner model'}) own the task end to end: understand, plan, implement, test, weigh the critique and conclude. Sol reads the owner's own prompts, the current plan/diff and the evidence, and advises; its verdict grants nothing, blocks nothing and holds no gate.`,
  `How to use it: 1) invite Sol EARLY — write the plan (or the open question) to a file and start \`node .claude/ukit/runtime/sol-review.mjs plan --session ${sid} --plan-file <f> [--question "<what you want checked>"]\` in the background; keep doing the allowed independent work meanwhile. 2) When it returns, check each important finding on the CURRENT plan/diff/tests: real -> put it into the plan, fix or test now; two reasonable options -> pick one and note the trade-off; a factual disagreement -> run the check that tells the two claims apart and decide by its result; stale (raised on an older version), already handled or out of scope -> note why in one line and move on; only a decision that only the owner can make -> ask exactly that and keep working on the rest. 3) At milestones, \`node .claude/ukit/runtime/sol-review.mjs final --session ${sid}\` gives a second look at the diff (open risks, changed behaviour). 4) Ask Sol again only with new evidence or a specific --question; never rerun to get a different verdict. Record your decision per important finding with --counter-file when you rerun. Sol timeout/error/disagreement -> note it and continue. Your required tests, acceptance criteria, Owner STOP, tool permissions and release policy apply on their own, independent of Sol. Never ask the owner to confirm a round or retype a command.`,
].join('\n');

// Claim → bounded preflight → commit (reattach the live task, or a new activation) → post-commit STOP check.
// Returns { ok:true, details, reattached } or { ok:false, message, code }.
async function masterRef(args) {
  try {
    const hooks = await import('../ukit/runtime/mission/hooks.mjs');
    const p = hooks.parseMasterRef(args);
    return p ? { ...p, hooks } : null;
  } catch { return null; }
}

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
  : status === 'selected' ? `Owner chọn phương án "${p.options?.find((o) => o.id === p.selectedOption)?.label || p.selectedOption}" (${p.selectedOption}) cho đề xuất "${p.summary}": thực hiện đúng phương án đó và tiếp tục cùng task.`
  : status === 'declined' && p.kind === 'route-choice' ? 'Owner không chọn phương án nào: giữ cách xử lý hiện tại và tiếp tục cùng task; không hỏi lại.'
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
    if (res.status === 'selected' && p.kind === 'route-choice') {
      const { recordRouteOwnerChoice } = await import('../ukit/index/decision-accept-route.mjs');
      recordRouteOwnerChoice(root, p.action, res.option.id, sid);
    }
    const msg = confirmationMessage(res.status, res.proposal || p);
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

// A blocked expansion runs nothing this turn, so the preflight's "the task runs on meanwhile" would be untrue here.
function blockedMessage(r) {
  const cause = String(r.message || '').replace(/\s*;?\s*trong lúc đó task (?:vẫn )?chạy[^.]*\./i, '').trim().replace(/[^.!?)]$/, '$&.');
  return `${cause} Lượt này đã dừng, chưa có việc nào chạy. Gửi một tin nhắn bình thường bất kỳ (ví dụ "tiếp tục") để task chạy${r.code === 'not-claude-code' ? ' theo default của UKit.' : ' và UKit tự thử lại Sol review.'}`;
}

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
      // Not the owner: the expanded body of the typed command itself (isMeta), a compaction summary, a job notice.
      if (e?.type !== 'user' || e.isSidechain || e.isMeta || e.isCompactSummary) continue;
      const c = e.message?.content;
      let text = null;
      if (typeof c === 'string') text = c;
      else if (Array.isArray(c)) { const b = c.find((x) => x?.type === 'text' && typeof x.text === 'string'); text = b ? b.text : null; }
      if (text === null || (e.origin?.kind !== 'human' && /^<(task-notification|local-command-(stdout|stderr|caveat)|system-reminder)/.test(text.trim()))) continue; // tool_result entries, host notices; what the owner typed counts however it starts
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
      // V5-01: a master file reference (--master <path> | @path) goes through the mission capture path (side file + sha256),
      // confined to the project root. The goal text is whatever else the owner typed (or a pointer to the file).
      const mref = args ? await masterRef(args) : null;
      const mf = mref ? mref.hooks.readMasterFile(root, mref.ref) : null;
      // A bare `@word` that is not a readable project file (scoped package, decorator, handle) stays plain goal text.
      if (mref && (mf.ok || mref.explicit)) {
        if (!mf.ok) return block(env, event, `Không đọc được master file "${mref.ref}" (${mf.reason}); chỉ chấp nhận file nằm trong thư mục dự án.`);
        await mref.hooks.captureStep({ projectRoot: root, payload: { prompt: mf.text, session_id: sid, ukit_harness: 'claude' } });
        args = mref.rest || `Complete the master file ${mf.rel} (captured in full in the mission journal).`;
      }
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
        return block(env, event, blockedMessage(r));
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
      if (!nl && !retry) { // an ordinary prompt with nothing to retry; "go on" in a new session takes the open Sol task along
        if (prompt.length > 80 || String(payload.ukit_prompt_origin || '').toLowerCase() === 'system' || !readSolReviewConfig(root).enabled || turnMarkerSeen(root, { sessionId: sid, prompt })) return PASS;
        const t = await adoptOpenTask(root, { sessionId: sid, prompt });
        if (!t) return PASS;
        writeTurnMarker(root, { sessionId: sid, kind: 'bind', goal: t.goal, prompt });
        const ids = openReviewFindings(t);
        return ctxOut(`${activeText(t.preflight?.details || {}, sid, 'continued from the previous session of this mission')}\nThe goals, plan and findings came along${ids.length ? `; still open: ${ids.join(', ')} - settle them on the current source with a final review under --session ${sid}` : ''}.`);
      }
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
      if (retry && open && !open.completedAt && open.final?.verdict !== 'ĐẠT') { clearRetryIntent(root, sid); return PASS; } // already active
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
      // Advisor model (3.7.8): Sol is a read-only advisor and never holds the source-edit gate. A missing/unbound
      // activation is bound to the live task (owner STOP wins) so its findings follow the work; the edit always passes
      // this hook — tool permissions, protect-files and the other independent gates in the chain still apply.
      if (EDIT_TOOLS.has(tool)) {
        const st = readSolState(root, sid);
        if (st?.activeTaskId === 'pending' && st.tasks?.pending && !st.tasks.pending.cancelled) {
          const liveNow = liveTask(root, sid);
          const since = Date.parse(st.tasks.pending.activatedAt || '') || 0;
          if (liveNow && !ownerStopSince(root, sid, since)) { try { bindActivation(root, { sessionId: sid, taskInstanceId: liveNow }); } catch { /* advisory */ } }
        }
        return PASS;
      }
    }
    return PASS;
  } catch {
    return PASS;
  }
}
