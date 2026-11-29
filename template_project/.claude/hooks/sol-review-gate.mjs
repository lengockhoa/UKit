// sol-review-gate.mjs — in-proc chain step for `/ukit:sol-review` (see docs/plans/SOL_REVIEW_DESIGN.md).
//  * UserPromptExpansion: preflight + activation (owner-typed slash command only). Failure blocks BEFORE any state write.
//  * PreToolUse: codex-rescue subagent denied unless the owner typed a /codex: command; source edits denied until Sol approves the plan.
//  * SessionStart: remember the main-session model (display only; never restricted).
// Fail-open on internal faults.

import fs from 'node:fs';
import path from 'node:path';
import { isSourceTarget } from './delegation-gate.mjs';
import {
  readSolReviewConfig, preflight, writeActivation, bindActivation, reattachActivation, claimExpansion, releaseClaim, revokeActivation, ownerStopSince, recordSessionModel, planApprovedFor, activeFor, readSolState,
} from '../ukit/runtime/sol-review.mjs';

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
      return PASS;
    }

    if (event === 'UserPromptExpansion') {
      if (payload.expansion_type !== 'slash_command' || !/^(ukit:)?sol-review$/.test(String(payload.command_name || ''))) return PASS;
      const cfg = readSolReviewConfig(root);
      if (!cfg.enabled) return block(env, event, 'Sol review đang tắt (`solReview.enabled=false`). Gửi prompt thường để chạy theo default của UKit.');
      if (!sid) return block(env, event, 'Sol review cần session id của host (không xác định được session) — gửi prompt thường để chạy theo default của UKit.');
      const args = String(payload.command_args ?? '').trim();
      const live = liveTask(root, sid);
      if (!args && !live) return block(env, event, 'Cần mục tiêu: `/ukit:sol-review <mục tiêu>`');
      // Claim first (before any await): a newer expansion takes a higher seq, so this one can no longer commit over it.
      const claim = claimExpansion(root, { sessionId: sid });
      // Bounded by the chain runner's per-step deadline (ctx.deadlineMs): a preflight that cannot finish
      // in time blocks (never activates on a partial check).
      const deadlineMs = Number(ctx?.deadlineMs) > 0 ? Number(ctx.deadlineMs) : 30000;
      const pf = await Promise.race([
        preflight({ projectRoot: root, payload, env, probe: true }),
        new Promise((resolve) => setTimeout(() => resolve({ ok: false, message: 'Preflight Sol review quá thời gian (CLI/gateway không phản hồi kịp). Kiểm tra mạng/gateway rồi thử lại. Hoặc gửi prompt thường để chạy theo default của UKit.' }), Math.max(1000, deadlineMs - 1000)).unref()),
      ]);
      if (!pf.ok) { releaseClaim(root, { sessionId: sid, claim }); return block(env, event, pf.message); }
      // Re-read after the (slow) preflight: a newer command may have routed another task meanwhile.
      const liveNow = liveTask(root, sid);
      if (!args && !liveNow) { releaseClaim(root, { sessionId: sid, claim }); return block(env, event, 'Cần mục tiêu: `/ukit:sol-review <mục tiêu>`'); }
      const prevActive = readSolState(root, sid)?.activeTaskId ?? null;
      let committed; let reattachedId = null;
      if (!args && liveNow) {
        committed = reattachActivation(root, { sessionId: sid, taskInstanceId: liveNow, claim });
        if (committed) reattachedId = liveNow;
        else {
          // The live task cannot be reattached (cancelled meanwhile): fall back to a fresh activation, still claim-guarded.
          committed = writeActivation(root, { sessionId: sid, goal: '', details: pf.details, claim });
          if (committed) bindActivation(root, { sessionId: sid, taskInstanceId: liveNow });
        }
      } else {
        committed = writeActivation(root, { sessionId: sid, goal: args, details: pf.details, claim });
      }
      if (!committed) return block(env, event, 'Lệnh `/ukit:sol-review` này đã bị thay thế bởi lệnh mới hơn, hoặc bạn đã dừng/hủy (STOP/cancel) trong lúc kiểm tra trước (preflight). Không kích hoạt Sol review; gõ lại `/ukit:sol-review <mục tiêu>` nếu vẫn muốn.');
      if (typeof ctx?.afterCommit === 'function') { try { ctx.afterCommit(); } catch { /* test seam */ } } // test-only seam; no-op in production
      if (ownerStopSince(root, sid, claim.at)) {
        revokeActivation(root, { sessionId: sid, claim, restoreTaskId: prevActive, reattachedId });
        return block(env, event, 'Bạn đã dừng (STOP) trong lúc `/ukit:sol-review` đang kích hoạt: Sol review không được bật. Gõ lại `/ukit:sol-review <mục tiêu>` nếu vẫn muốn.');
      }
      const d = pf.details;
      const ctxText = [
        `[ukit sol-review ACTIVE] Reviewer: ${d.reviewerModel} (read-only, effort ${d.effort}${d.effortNote ? `; ${d.effortNote}` : ''}). Roles: main session (${d.mainModel || 'owner model'}) orchestrates, Sonnet feature-implementer implements, Sol reviews.`,
        `Protocol: 1) write the plan to a file; 2) run \`node .claude/ukit/runtime/sol-review.mjs plan --session ${sid} --plan-file <f>\`; 3) edit source ONLY after verdict ĐỒNG Ý (PHẢN BIỆN -> counter-review every finding with evidence via --counter-file, fix only valid ones, rerun; rounds bounded by solReview.maxRounds, BLOCKED_WITH_EVIDENCE -> report to owner, no new rounds); 4) delegate implementation to the Sonnet feature-implementer; 5) run \`node .claude/ukit/runtime/sol-review.mjs final --session ${sid}\`; 6) done only after ĐẠT for the current diff (any later change needs a new final review).`,
      ].join('\n');
      // Plain-text context, NOT hookSpecificOutput: the --emit-verdict chain runner treats a clean
      // hookSpecificOutput as the chain's verdict and would stop before skill-router mints/binds the task.
      return { code: 0, stdout: `${ctxText}\n`, stderr: '' };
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
          return block(env, event, 'Sol review chưa gắn được vào task của phiên này (route chưa xác minh): gõ lại `/ukit:sol-review <mục tiêu>` để gắn, hoặc `node .claude/ukit/runtime/sol-review.mjs cancel` để tắt chế độ.');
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
