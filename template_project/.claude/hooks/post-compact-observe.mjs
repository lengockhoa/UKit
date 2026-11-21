// post-compact-observe.mjs - PostCompact chain step (observe-only, always code 0, fail-open).
// Records COMPACT_SUCCEEDED; an empty/unusable summary (<200 chars) is flagged as failure class 11.
// Only the summary LENGTH is stored, never its text.
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const hookFailClosed = false;
const NONE = { code: 0, stdout: '', stderr: '' };
const HOOKS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const MIN_SUMMARY_CHARS = 200;

async function handle(ctx) {
  const root = ctx.projectRoot || process.cwd();
  const p = ctx.payload || {};
  const sw = await import(pathToFileURL(path.join(HOOKS_DIR, 'stop-failure-rescue.mjs')).href);
  const len = typeof p.compact_summary === 'string' ? p.compact_summary.trim().length : 0;
  const empty = len < MIN_SUMMARY_CHARS;
  await sw.appendEvent(root, {
    ts: new Date().toISOString(), type: 'COMPACT_SUCCEEDED', trigger: String(p.trigger || '').slice(0, 20),
    summaryChars: len, ...(empty ? { cls: 11, name: 'empty-compaction-summary', flag: 'empty-summary' } : {}),
  });
  return NONE;
}

export async function runHook(ctx = {}) {
  try {
    const deadlineMs = Number(ctx.deadlineMs || process.env.HOOK_DEADLINE_MS) || 2000;
    let timer;
    const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(NONE), Math.max(100, deadlineMs - 100)); timer.unref?.(); });
    return await Promise.race([handle(ctx), timeout]).finally(() => clearTimeout(timer));
  } catch {
    return NONE;
  }
}
