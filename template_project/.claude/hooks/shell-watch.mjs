// shell-watch.mjs - UserPromptSubmit chain step (advisory, always code 0, fail-open).
// Emits an ACTION directive when hung shells / stalled background tasks exist, plus a cached
// once-per-session "UKit is older than npm" reminder (ukit/runtime/update-notice.mjs).
// Claude Code: JSON hookSpecificOutput.additionalContext; omp: plain text (bridge appends it).
// Logic lives in ukit/runtime/shell-watch.mjs.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const hookFailClosed = false;
const NONE = { code: 0, stdout: '', stderr: '' };
const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

export async function runHook(ctx = {}) {
  const startedAt = Date.now(); // the slot budget includes config read + runtime import
  try {
    const projectRoot = ctx.projectRoot || process.cwd();
    let config = null;
    try { config = JSON.parse((await fsp.readFile(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8')).replace(/^\uFEFF/, '')); } catch { /* defaults */ }
    const mod = await import(pathToFileURL(path.join(MODULE_DIR, '..', 'ukit', 'runtime', 'shell-watch.mjs')).href);
    // Deadline contract: never outlive the chain slot (ctx.deadlineMs or HOOK_DEADLINE_MS).
    const deadlineMs = Number(ctx.deadlineMs || process.env.HOOK_DEADLINE_MS) || 2000;
    let timer;
    const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(''), Math.max(100, deadlineMs - 100 - (Date.now() - startedAt))); timer.unref?.(); });
    // Update reminder (cached; the npm lookup runs in a detached child at most once per intervalHours).
    // Each check races the deadline on its own, so a slow notice never drops the shell-watch ACTION line;
    // the notice is marked shown only once it is actually part of the output.
    const sessionId = String(ctx.payload?.session_id || '');
    let un = null;
    const notice = (async () => {
      try {
        // ctx.updateNoticeModule: test seam (a module-shaped object); production imports the runtime file.
        un = ctx.updateNoticeModule || await import(pathToFileURL(path.join(MODULE_DIR, '..', 'ukit', 'runtime', 'update-notice.mjs')).href);
        return await un.getUpdateNotice({ projectRoot, config, sessionId, markShown: false });
      } catch { return ''; }
    })();
    const settle = (p) => Promise.race([p.catch(() => ''), timeout]);
    const watchRun = ctx.runShellWatch ? ctx.runShellWatch({ projectRoot, config }) : mod.runShellWatch({ projectRoot, config });
    const [watch, update] = await Promise.all([settle(watchRun), settle(notice)]).finally(() => clearTimeout(timer));
    // The "shown" marker write is bounded by what is left of the slot; if it cannot finish, the line is still delivered.
    const left = deadlineMs - 50 - (Date.now() - startedAt);
    if (update && un?.markNoticeShown && left > 0) {
      let t2;
      await Promise.race([un.markNoticeShown({ projectRoot, sessionId, text: update }).catch(() => {}), new Promise((r) => { t2 = setTimeout(r, left); t2.unref?.(); })]).finally(() => clearTimeout(t2));
    }
    const text = [watch, update].filter(Boolean).join('\n');
    if (!text) return NONE;
    const env = ctx.env || process.env;
    const omp = ctx.payload?.ukit_harness === 'omp' || env.UKIT_HARNESS === 'omp';
    const stdout = omp
      ? `${text}\n`
      : `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: text } })}\n`;
    return { code: 0, stdout, stderr: '' };
  } catch {
    return NONE;
  }
}
