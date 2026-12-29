// project-important.mjs — SessionStart chain step (advisory, always code 0).
//
// Puts the owner's PROJECT_IMPORTANT.md into the main session. It runs inside the chain runner, so it needs
// no bash: the rules reach the model on every platform. Rendering lives in runtime/project-important.mjs.
// project-important.sh stays for settings that still name it.
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const UNREADABLE = '[UKit] PROJECT_IMPORTANT.md was not injected: the file could not be read. Run `ukit doctor`.';
const out = (text) => ({ code: 0, stdout: `${text}\n`, stderr: '' });

// Deadline contract: the chain runner passes ctx.deadlineMs; answer with the warning before it.
export async function runHook(ctx = {}) {
  const budget = Number.isFinite(ctx.deadlineMs) && ctx.deadlineMs > 0 ? Math.max(1, ctx.deadlineMs - 250) : 3000;
  let timer;
  const expired = new Promise((resolve) => {
    timer = setTimeout(() => resolve(out(UNREADABLE)), budget);
    timer.unref?.();
  });
  try {
    return await Promise.race([render(ctx), expired]);
  } finally {
    clearTimeout(timer);
  }
}

async function render(ctx) {
  try {
    const projectRoot = ctx.env?.CLAUDE_PROJECT_DIR || ctx.projectRoot || process.cwd();
    const runtime = path.join(projectRoot, '.claude', 'ukit', 'runtime', 'project-important.mjs');
    const mod = await import(pathToFileURL(runtime).href);
    const inspection = await mod.renderProjectImportantForProject(projectRoot);
    return out(inspection?.rendered || UNREADABLE);
  } catch {
    return out(UNREADABLE);
  }
}
