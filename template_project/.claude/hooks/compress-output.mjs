// compress-output.mjs — in-proc chain step for PostToolUse Bash output compression.
//
// `runHook(ctx)` runs inside hook-chain-runner (no bash, no second node): the payload is already
// parsed by the runner, so the per-call bash staging + node startup of compress-output.sh is gone.
// ADVISORY: always code 0. A missing/failed runtime announces itself (never a silent pass) and the
// raw tool output reaches the model unchanged. compress-output.sh stays as the CLI/legacy wrapper
// for hosts that spawn hooks directly.
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const hookFailClosed = false;

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const RUNTIME = path.join(MODULE_DIR, '..', 'ukit', 'runtime', 'output-compression.mjs');
const RUNTIME_FAILED =
  '{"systemMessage":"UKit output-compression failed before it could compress this tool output; the raw output was passed through uncompressed. Run `ukit doctor` if this repeats."}\n';

export async function runHook(ctx = {}) {
  let payload = ctx.payload;
  if (!payload || typeof payload !== 'object') {
    try { payload = JSON.parse(ctx.payloadText || '{}'); } catch { payload = {}; }
  }
  const projectRoot = ctx.env?.CLAUDE_PROJECT_DIR || ctx.projectRoot || process.cwd();
  let mod;
  try { mod = await import(pathToFileURL(RUNTIME).href); } catch { return { code: 0, stdout: RUNTIME_FAILED, stderr: '' }; }
  if (typeof mod.compressHookPayload !== 'function') return { code: 0, stdout: RUNTIME_FAILED, stderr: '' };
  const messages = [];
  mod.setCompressionMessageEmitter?.((line) => messages.push(line));
  try {
    const out = await mod.compressHookPayload(payload, { projectRoot });
    // A replacement JSON object must stay the sole stdout document; side messages only accompany plain text.
    if (out && out.trimStart().startsWith('{')) return { code: 0, stdout: out, stderr: '' };
    return { code: 0, stdout: messages.join('') + (out || ''), stderr: '' };
  } catch (error) {
    return { code: 0, stdout: RUNTIME_FAILED, stderr: String(error?.message || error).slice(0, 200) };
  } finally {
    mod.setCompressionMessageEmitter?.(null);
  }
}
