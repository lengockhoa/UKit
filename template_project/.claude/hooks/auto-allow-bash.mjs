// auto-allow-bash.mjs — in-proc chain step for the PreToolUse Bash allow-rule minter (no bash, no second node).
// ADVISORY: always code 0, silent stdout (same as the .sh, incl. on infra failure/timeout: the command just falls
// back to the normal permission prompt). The deadline may abandon the step only BEFORE the write phase starts
// (see auto-allow-bash-core.mjs); once writing, the short write completes so no lock is left behind.
// auto-allow-bash.sh stays as the wrapper for direct-spawn hosts.
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const hookFailClosed = false;

const RUNTIME_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ukit', 'runtime');
const SILENT = { code: 0, stdout: '', stderr: '' };

export async function runHook(ctx = {}) {
  let payload = ctx.payload;
  if (!payload || typeof payload !== 'object') {
    try { payload = JSON.parse(ctx.payloadText || '{}'); } catch { payload = {}; }
  }
  const env = ctx.env || process.env;
  const projectRoot = env.CLAUDE_PROJECT_DIR || ctx.projectRoot || process.cwd();
  const deadlineMs = Math.min(8000, Number.isFinite(ctx.deadlineMs) && ctx.deadlineMs > 0 ? ctx.deadlineMs : 8000); // same 8s self-deadline as the .sh
  let mod;
  try { mod = await import(pathToFileURL(path.join(RUNTIME_DIR, 'auto-allow-bash-core.mjs')).href); } catch { return SILENT; }
  if (typeof mod.evaluateAutoAllowBash !== 'function') return SILENT;
  const ac = new AbortController();
  const state = { writing: false };
  const abandon = () => { if (!state.writing) ac.abort(); };
  ctx.signal?.addEventListener?.('abort', abandon, { once: true });
  let timer;
  try {
    const late = new Promise((resolve) => { timer = setTimeout(() => { abandon(); if (!state.writing) resolve(null); }, deadlineMs); timer.unref?.(); });
    await Promise.race([mod.evaluateAutoAllowBash({ payload, projectRoot, env, runtimeDir: RUNTIME_DIR, deadlineMs, signal: ac.signal, state }), late]);
    return SILENT;
  } catch {
    return SILENT;
  } finally {
    clearTimeout(timer);
    ctx.signal?.removeEventListener?.('abort', abandon);
  }
}
