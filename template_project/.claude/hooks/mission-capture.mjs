// mission-capture.mjs - UserPromptSubmit + SessionEnd (V5-06 last-reply check) + PostToolUse(TodoWrite|TaskCreate|TaskUpdate|TaskStop, background Bash) chain step (WP4).
// Records the (redacted) prompt into the mission journal, classifies it into the requirement graph, and mirrors
// todo/task tool calls into graph task status. Emits nothing to the model except one short drift line when the
// drift signature changes. Advisory: always code 0, fail-open, deadline-bounded. Logic: ukit/runtime/mission/hooks.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const hookFailClosed = false;
const NONE = { code: 0, stdout: '', stderr: '' };
const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

export async function runHook(ctx = {}) {
  let timer;
  try {
    // V5-19 approval wait: Notification opens it; Pre/PostToolUse(Failure)/UserPromptSubmit of the session close it (marker-gated, cheap).
    const ev = ctx.payload?.hook_event_name;
    const hooksUrl = () => pathToFileURL(path.join(MODULE_DIR, '..', 'ukit', 'runtime', 'mission', 'hooks.mjs')).href;
    // omp forwards only async-job notices under this name (ukit_omp_jobs, no permission prompt) -> those skip this branch; degrades silently.
    if (ev === 'Notification' && !Array.isArray(ctx.payload?.ukit_omp_jobs)) {
      const mod = await import(hooksUrl());
      await mod.approvalDelayStep({ projectRoot: ctx.projectRoot || process.cwd(), payload: ctx.payload });
      return NONE;
    }
    // Marker dir pre-check before any import: no open approval wait anywhere -> nothing to close.
    const anyApprovalOpen = () => { try { return fs.readdirSync(path.join(ctx.projectRoot || process.cwd(), '.ukit', 'storage', 'mission-approval')).some((f) => f.endsWith('.open')); } catch { return false; } };
    if (['PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'UserPromptSubmit'].includes(ev) && anyApprovalOpen()) {
      const mod = await import(hooksUrl());
      if (mod.hasApprovalMarker(ctx.projectRoot || process.cwd(), ctx.payload)) await mod.approvalDelayStep({ projectRoot: ctx.projectRoot || process.cwd(), payload: ctx.payload });
    }
    // Cheap path: the PostToolUse(Bash) step acts only on a background launch; everything else bails before any import.
    if (ctx.payload?.tool_name === 'Bash') {
      const p = ctx.payload;
      if (p.hook_event_name === 'PostToolUse' && /\bgit\s+(?:-C\s+\S+\s+)?worktree\s+add\b/.test(String(p.tool_input?.command || ''))) {
        const mod = await import(pathToFileURL(path.join(MODULE_DIR, '..', 'ukit', 'runtime', 'mission', 'hooks.mjs')).href);
        mod.worktreeClaimStep({ projectRoot: ctx.projectRoot || process.cwd(), payload: p });
        return NONE;
      }
      const a = [p.tool_response, p.tool_output, p.tool_result].some((r) => (r?.async || r?.details?.async)?.jobId); // omp background shape
      if (!(['PostToolUse', 'PostToolUseFailure'].includes(p.hook_event_name) && (p.tool_input?.run_in_background === true || p.tool_input?.async === true || a))) return NONE;
    } else if (ctx.payload?.hook_event_name === 'PostToolUseFailure' && !['Agent', 'Task'].includes(ctx.payload?.tool_name)) {
      // PostToolUseFailure matches every tool: only a failed dispatch (escalation evidence) needs the mission module.
      return NONE;
    }
    const projectRoot = ctx.projectRoot || process.cwd();
    const payload = ctx.payload && typeof ctx.payload === 'object' ? ctx.payload : {};
    const deadlineMs = Number(ctx.deadlineMs || process.env.HOOK_DEADLINE_MS) || 2000;
    const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(''), Math.max(100, deadlineMs - 150)); timer.unref?.(); });
    const work = (async () => {
      const mod = await import(pathToFileURL(path.join(MODULE_DIR, '..', 'ukit', 'runtime', 'mission', 'hooks.mjs')).href);
      if (Array.isArray(payload.ukit_omp_jobs)) { await mod.ompJobNoticeStep({ projectRoot, payload }); return ''; } // omp async-result notice
      if (['SessionEnd', 'Stop'].includes(payload.hook_event_name)) { await mod.sessionEndPlaybookStep({ projectRoot, payload }); return ''; }
      if (['Agent', 'Task'].includes(payload.tool_name)) {
        const r = await mod.dispatchStep({ projectRoot, payload });
        if (r?.note && payload.hook_event_name !== 'PreToolUse') return { note: r.note };
        return payload.hook_event_name === 'PreToolUse' && r?.verdict ? { verdict: r.verdict } : '';
      }
      if (payload.tool_name === 'Bash') { await mod.bashJobStep({ projectRoot, payload }); return ''; }
      if (payload.tool_name === 'TaskStop') { await mod.taskStopStep({ projectRoot, payload }); return ''; }
      if (payload.hook_event_name === 'PostToolUse') { await mod.todoMirrorStep({ projectRoot, payload }); return ''; }
      if (payload.tool_name) return '';
      return mod.captureStep({ projectRoot, payload });
    })();
    const text = await Promise.race([work, timeout]);
    if (!text) return NONE;
    const env = ctx.env || process.env;
    if (text.verdict) {
      const out = `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', ...text.verdict } })}\n`;
      if (text.verdict.permissionDecision !== 'deny') return { code: 0, stdout: out, stderr: '' };
      return { code: env.UKIT_HOOK_CHAIN_RUNNER ? 2 : 0, stdout: out, stderr: `BLOCKED: ${text.verdict.permissionDecisionReason}\n` };
    }
    const omp = payload.ukit_harness === 'omp' || env.UKIT_HARNESS === 'omp';
    const line = text.note || text;
    const stdout = omp ? `${line}\n`
      : `${JSON.stringify({ hookSpecificOutput: { hookEventName: ['PostToolUse', 'PostToolUseFailure'].includes(payload.hook_event_name) ? payload.hook_event_name : 'UserPromptSubmit', additionalContext: line } })}\n`;
    return { code: 0, stdout, stderr: '' };
  } catch {
    return NONE;
  } finally {
    clearTimeout(timer);
  }
}
