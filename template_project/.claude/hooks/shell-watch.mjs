// shell-watch.mjs - UserPromptSubmit chain step (advisory, always code 0, fail-open).
// Emits an ACTION directive when hung shells / stalled background tasks exist.
// Claude Code: JSON hookSpecificOutput.additionalContext; omp: plain text (bridge appends it).
// Logic lives in ukit/runtime/shell-watch.mjs.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const hookFailClosed = false;
const NONE = { code: 0, stdout: '', stderr: '' };
const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

export async function runHook(ctx = {}) {
  try {
    const projectRoot = ctx.projectRoot || process.cwd();
    let config = null;
    try { config = JSON.parse(await fsp.readFile(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8')); } catch { /* defaults */ }
    const mod = await import(pathToFileURL(path.join(MODULE_DIR, '..', 'ukit', 'runtime', 'shell-watch.mjs')).href);
    // Deadline contract: never outlive the chain slot (ctx.deadlineMs or HOOK_DEADLINE_MS).
    const deadlineMs = Number(ctx.deadlineMs || process.env.HOOK_DEADLINE_MS) || 2000;
    let timer;
    const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(''), Math.max(100, deadlineMs - 100)); timer.unref?.(); });
    const text = await Promise.race([mod.runShellWatch({ projectRoot, config }), timeout]).finally(() => clearTimeout(timer));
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
