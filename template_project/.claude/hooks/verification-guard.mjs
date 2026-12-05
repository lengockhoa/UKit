// verification-guard.mjs — in-proc chain step for PreToolUse Bash verification-order advice (no bash,
// no second node). ADVISORY: always code 0. verification-guard.sh stays as the wrapper for direct-spawn hosts.
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const hookFailClosed = false;

const RUNTIME_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ukit', 'runtime');
const FAILED = '{"systemMessage":"UKit verification-guard failed before it could evaluate this command; it was allowed without verification tracking. Run `ukit doctor` if this repeats."}\n';

export async function runHook(ctx = {}) {
  let payload = ctx.payload;
  if (!payload || typeof payload !== 'object') {
    try { payload = JSON.parse(ctx.payloadText || '{}'); } catch { payload = {}; }
  }
  const projectRoot = ctx.env?.CLAUDE_PROJECT_DIR || ctx.projectRoot || process.cwd();
  const deadlineMs = Number.isFinite(ctx.deadlineMs) && ctx.deadlineMs > 0 ? ctx.deadlineMs : 3000;
  let mod;
  try { mod = await import(pathToFileURL(path.join(RUNTIME_DIR, 'verification-guard-core.mjs')).href); } catch { return { code: 0, stdout: FAILED, stderr: '' }; }
  if (typeof mod.evaluateVerificationGuard !== 'function') return { code: 0, stdout: FAILED, stderr: '' };
  let timer;
  try {
    const late = new Promise((resolve) => { timer = setTimeout(() => resolve(null), deadlineMs); timer.unref?.(); });
    const out = await Promise.race([mod.evaluateVerificationGuard({ payload, projectRoot, runtimeDir: RUNTIME_DIR, deadlineMs }), late]);
    return { code: 0, stdout: out === null ? mod.lateMessage(deadlineMs) : out, stderr: '' };
  } catch (error) {
    return { code: 0, stdout: FAILED, stderr: String(error?.message || error).slice(0, 200) };
  } finally {
    clearTimeout(timer);
  }
}
