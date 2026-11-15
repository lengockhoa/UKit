// session-episode-start.mjs - SessionStart in-proc chain step (3.5.4).
//
// Episodes must not depend on SessionEnd alone: a long-lived session (or a crash) never
// reaches it. On every SessionStart source (startup, resume, clear, compact) this step
// launches ONE detached, throttled worker that records the finished tasks of earlier
// ledgers and of the still-open session (`ukit memory episode --start`) - same
// writeEpisode/backfill code and dedupe keys as SessionEnd, so a later SessionEnd is a
// no-op for what is already written.
//
// Advisory end-to-end: always { code: 0 }, no output, async fs only, bounded by the chain
// deadline. The CLI resolution (and the stale-CLI refusal) happens inside the detached
// worker, never here.

import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const OK = { code: 0, stdout: '', stderr: '' };

export async function runHook(ctx = {}) {
  try {
    const payload = ctx && typeof ctx.payload === 'object' && ctx.payload ? ctx.payload : {};
    const root = typeof ctx.projectRoot === 'string' && ctx.projectRoot
      ? ctx.projectRoot
      : (typeof payload.cwd === 'string' && payload.cwd ? payload.cwd : process.env.CLAUDE_PROJECT_DIR);
    if (!root) return OK;
    const here = path.dirname(fileURLToPath(import.meta.url));
    const trigger = await import(pathToFileURL(path.join(here, '..', 'ukit', 'runtime', 'self-improve-trigger.mjs')).href);
    const budget = Number(ctx.deadlineMs) > 0 ? Number(ctx.deadlineMs) : 2000;
    await Promise.race([
      trigger.triggerEpisodeStart({ projectRoot: root }),
      new Promise((resolve) => { setTimeout(resolve, Math.max(100, budget - 200)).unref?.(); }),
    ]);
  } catch { /* advisory */ }
  return OK;
}
