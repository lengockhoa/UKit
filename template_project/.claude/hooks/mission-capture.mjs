// mission-capture.mjs - UserPromptSubmit + PostToolUse(TodoWrite|TaskCreate|TaskUpdate) chain step (WP4).
// Records the (redacted) prompt into the mission journal, classifies it into the requirement graph, and mirrors
// todo/task tool calls into graph task status. Emits nothing to the model except one short drift line when the
// drift signature changes. Advisory: always code 0, fail-open, deadline-bounded. Logic: ukit/runtime/mission/hooks.mjs.
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const hookFailClosed = false;
const NONE = { code: 0, stdout: '', stderr: '' };
const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

export async function runHook(ctx = {}) {
  let timer;
  try {
    const projectRoot = ctx.projectRoot || process.cwd();
    const payload = ctx.payload && typeof ctx.payload === 'object' ? ctx.payload : {};
    const deadlineMs = Number(ctx.deadlineMs || process.env.HOOK_DEADLINE_MS) || 2000;
    const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(''), Math.max(100, deadlineMs - 150)); timer.unref?.(); });
    const work = (async () => {
      const mod = await import(pathToFileURL(path.join(MODULE_DIR, '..', 'ukit', 'runtime', 'mission', 'hooks.mjs')).href);
      if (['Agent', 'Task'].includes(payload.tool_name)) { await mod.dispatchStep({ projectRoot, payload }); return ''; }
      if (payload.hook_event_name === 'PostToolUse') { await mod.todoMirrorStep({ projectRoot, payload }); return ''; }
      if (payload.tool_name) return '';
      return mod.captureStep({ projectRoot, payload });
    })();
    const text = await Promise.race([work, timeout]);
    if (!text) return NONE;
    const env = ctx.env || process.env;
    const omp = payload.ukit_harness === 'omp' || env.UKIT_HARNESS === 'omp';
    const stdout = omp ? `${text}\n`
      : `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: text } })}\n`;
    return { code: 0, stdout, stderr: '' };
  } catch {
    return NONE;
  } finally {
    clearTimeout(timer);
  }
}
