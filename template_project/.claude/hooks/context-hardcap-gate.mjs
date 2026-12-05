// context-hardcap-gate.mjs — in-proc chain step for the PreToolUse context hard-cap gate (no bash, no second
// node). FAIL-CLOSED registered: the STOP tier returns code 2; infra failures replicate the .sh outcome
// (announced fail-open, exit 0) and a runner-level deadline/throw is handled by the runner's fail-closed path.
// context-hardcap-gate.sh stays as the wrapper for direct-spawn hosts.
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const hookFailClosed = true;

const RUNTIME_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ukit', 'runtime');
const CRASHED = '{"systemMessage":"UKit context hard-cap gate: evaluation crashed before finishing; this tool call proceeded without the context check. Run `ukit install` if this repeats."}\n';

export async function runHook(ctx = {}) {
  let payload = ctx.payload;
  if (!payload || typeof payload !== 'object') {
    try { payload = JSON.parse(ctx.payloadText || '{}'); } catch { payload = {}; }
  }
  const projectRoot = ctx.env?.CLAUDE_PROJECT_DIR || ctx.projectRoot || process.cwd();
  const deadlineMs = Math.min(3000, Number.isFinite(ctx.deadlineMs) && ctx.deadlineMs > 0 ? ctx.deadlineMs : 3000); // same 3s self-deadline as the .sh
  let mod;
  try { mod = await import(pathToFileURL(path.join(RUNTIME_DIR, 'context-hardcap-core.mjs')).href); } catch { return { code: 0, stdout: CRASHED, stderr: '' }; }
  if (typeof mod.evaluateHardcapGate !== 'function') return { code: 0, stdout: CRASHED, stderr: '' };
  let timer;
  try {
    const late = new Promise((resolve) => { timer = setTimeout(() => resolve(null), deadlineMs); timer.unref?.(); });
    const out = await Promise.race([mod.evaluateHardcapGate({ payload, projectRoot, runtimeDir: RUNTIME_DIR }), late]);
    return out === null ? { code: 0, stdout: mod.lateMessage(deadlineMs), stderr: '' } : out;
  } catch {
    return { code: 0, stdout: CRASHED, stderr: '' };
  } finally {
    clearTimeout(timer);
  }
}
