// pre-edit-backup.mjs — in-proc chain step for the PreToolUse Edit|Write Safe Patch rollback backup (no bash,
// no second node). ADVISORY: a backup failure never blocks the edit (same codes as the .sh: 0, or 1 on error).
// pre-edit-backup.sh stays as the wrapper for direct-spawn hosts.
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const hookFailClosed = false;

const INDEX_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ukit', 'index');
const MISSING = '{"systemMessage":"UKit pre-edit-backup: index script missing — run: ukit install"}\n';

export async function runHook(ctx = {}) {
  const projectRoot = ctx.env?.CLAUDE_PROJECT_DIR || ctx.projectRoot || process.cwd();
  const payloadText = typeof ctx.payloadText === 'string' ? ctx.payloadText : JSON.stringify(ctx.payload || {});
  const deadlineMs = Math.min(3000, Number.isFinite(ctx.deadlineMs) && ctx.deadlineMs > 0 ? ctx.deadlineMs : 3000); // same 3s self-deadline as the .sh
  let mod;
  try { mod = await import(pathToFileURL(path.join(INDEX_DIR, 'pre-edit-backup.mjs')).href); } catch { return { code: 0, stdout: MISSING, stderr: '' }; }
  if (typeof mod.runBackupHook !== 'function') return { code: 0, stdout: MISSING, stderr: '' };
  let timer;
  try {
    // Deadline = silent exit 0, exactly like the CLI self-deadline the .sh relies on.
    const late = new Promise((resolve) => { timer = setTimeout(() => resolve({ code: 0, stdout: '', stderr: '' }), deadlineMs); timer.unref?.(); });
    const out = await Promise.race([mod.runBackupHook({ projectRoot, payloadText }), late]);
    // V5-15: a bound-worktree scope refusal is a real deny in the chain (exit 2); the direct CLI keeps exit 1.
    return out?.deny ? { code: 2, stdout: out.stdout, stderr: out.stderr.replace(/^.*\n?/, `BLOCKED: ${out.stderr.replace(/^.*?ERROR: /, '').trim()}\n`) } : out;
  } catch (error) {
    return { code: 1, stdout: '', stderr: `[ukit-safe-patch] backup ERROR: ${error?.message || error}\n` };
  } finally {
    clearTimeout(timer);
  }
}
