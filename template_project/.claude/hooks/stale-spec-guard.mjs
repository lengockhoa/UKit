// stale-spec-guard.mjs — in-proc chain step for the PreToolUse Edit|Write Safe Patch stale-spec guard (no bash,
// no second node). FAIL-CLOSED registered: a stale/ambiguous risky spec returns code 2 exactly as the .sh did;
// the .sh's own degrade outcomes are replicated (missing script / deadline → announced exit 0, crash → exit 1
// + announcement) and a runner-level deadline/throw is handled by the runner's fail-closed path.
// stale-spec-guard.sh stays as the wrapper for direct-spawn hosts.
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const hookFailClosed = true;

const INDEX_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ukit', 'index');
const MISSING = '{"systemMessage":"UKit stale-spec guard: index script missing — run: ukit install"}\n';
const QMARKS = String.fromCharCode(34, 39, 96);
// Same predicate as the .sh worktree early-exit: ".worktrees/" must start a path component.
const WORKTREE_COMPONENT = new RegExp(`(^|[\\/\\s=${QMARKS}])\\.worktrees/`);

export function isWorktreeScoped(payloadText) {
  if (!payloadText.includes('.worktrees/')) return false;
  try {
    const payload = JSON.parse(payloadText || '{}');
    const ti = payload && typeof payload === 'object' && payload.tool_input && typeof payload.tool_input === 'object' ? payload.tool_input : {};
    const inWorktree = (v) => typeof v === 'string' && WORKTREE_COMPONENT.test(v);
    // A multi-file edit is skipped only when every file it lists is in a worktree.
    if (Array.isArray(ti.paths) && ti.paths.length) return ti.paths.every(inWorktree);
    return [ti.file_path, ti.path, ti.command].some(inWorktree);
  } catch {
    return false; // fail open to the real check, as the .sh does
  }
}

const sysMsg = (text) => `${JSON.stringify({ systemMessage: text })}\n`;

export async function runHook(ctx = {}) {
  const projectRoot = ctx.env?.CLAUDE_PROJECT_DIR || ctx.projectRoot || process.cwd();
  const payloadText = typeof ctx.payloadText === 'string' ? ctx.payloadText : JSON.stringify(ctx.payload || {});
  let mod;
  try { mod = await import(pathToFileURL(path.join(INDEX_DIR, 'stale-spec-check.mjs')).href); } catch { return { code: 0, stdout: MISSING, stderr: '' }; }
  if (typeof mod.runStaleSpecHook !== 'function') return { code: 0, stdout: MISSING, stderr: '' };
  if (isWorktreeScoped(payloadText)) return { code: 0, stdout: '', stderr: '' };
  const deadlineMs = Math.min(3000, Number.isFinite(ctx.deadlineMs) && ctx.deadlineMs > 0 ? ctx.deadlineMs : 3000); // same 3s self-deadline as the .sh
  let timer;
  try {
    const late = new Promise((resolve) => { timer = setTimeout(() => resolve(null), deadlineMs); timer.unref?.(); });
    const out = await Promise.race([mod.runStaleSpecHook({ projectRoot, payloadText }), late]);
    return out === null ? { code: 0, stdout: sysMsg(mod.staleSpecLateMessage(deadlineMs)), stderr: '' } : out;
  } catch (error) {
    return { code: 1, stdout: sysMsg(mod.staleSpecCrashMessage(error)), stderr: `[ukit-safe-patch] ERROR: ${error?.message || error}\n` };
  } finally {
    clearTimeout(timer);
  }
}
