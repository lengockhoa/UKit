// compress-output.mjs — in-proc chain step for PostToolUse Bash output compression (no bash, no
// second node). ADVISORY: always code 0; a failed/late runtime announces itself and the raw output
// passes through. compress-output.sh stays as the legacy wrapper for hosts that spawn hooks.
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const hookFailClosed = false;

const RUNTIME = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ukit', 'runtime', 'output-compression.mjs');
const RUNTIME_FAILED =
  '{"systemMessage":"UKit output-compression failed before it could compress this tool output; the raw output was passed through uncompressed. Run `ukit doctor` if this repeats."}\n';
const LATE = (ms) => `{"systemMessage":"UKit output-compression exceeded its ${ms}ms deadline; the raw output was passed through uncompressed."}\n`;

export async function runHook(ctx = {}) {
  let payload = ctx.payload;
  if (!payload || typeof payload !== 'object') {
    try { payload = JSON.parse(ctx.payloadText || '{}'); } catch { payload = {}; }
  }
  const projectRoot = ctx.env?.CLAUDE_PROJECT_DIR || ctx.projectRoot || process.cwd();
  const deadlineMs = Number.isFinite(ctx.deadlineMs) && ctx.deadlineMs > 0 ? ctx.deadlineMs : 12000;
  let mod;
  try { mod = await import(pathToFileURL(RUNTIME).href); } catch { return { code: 0, stdout: RUNTIME_FAILED, stderr: '' }; }
  if (typeof mod.compressHookPayload !== 'function') return { code: 0, stdout: RUNTIME_FAILED, stderr: '' };
  const messages = [];
  mod.setCompressionMessageEmitter?.((line) => messages.push(line));
  let timer;
  let lateReturn = false;
  try {
    const late = new Promise((resolve) => { timer = setTimeout(() => resolve(LATE), deadlineMs); timer.unref?.(); });
    const out = await Promise.race([mod.compressHookPayload(payload, { projectRoot }), late]);
    if (out === LATE) {
      // The abandoned compression may still emit: keep a discard sink so it never reaches fd 1.
      lateReturn = true;
      return { code: 0, stdout: LATE(deadlineMs), stderr: '' };
    }
    // A replacement JSON object must stay the sole stdout document; side messages only accompany plain text.
    if (out && out.trimStart().startsWith('{')) return { code: 0, stdout: out, stderr: '' };
    return { code: 0, stdout: messages.join('') + (out || ''), stderr: '' };
  } catch (error) {
    return { code: 0, stdout: RUNTIME_FAILED, stderr: String(error?.message || error).slice(0, 200) };
  } finally {
    clearTimeout(timer);
    mod.setCompressionMessageEmitter?.(lateReturn ? () => {} : null);
  }
}
