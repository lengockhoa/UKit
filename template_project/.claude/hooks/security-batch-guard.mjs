// security-batch-guard.mjs — PreToolUse chain step (in-proc runHook(ctx)).
// ACTIVE ONLY while `.ukit/storage/security/active-batch.json` exists: then Edit/Write/MultiEdit/NotebookEdit may only
// touch files allowed by the approved remediation batch (ukit/security/batch.mjs checkWrite). Otherwise a single stat() no-op.
// Bash writes cannot be pre-checked; validateBatch (post-write diff) catches them. Codex has no hooks: the command
// doc mandates `batch check <file>` before each edit. Fail-closed on internal error while a batch is active.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const hookFailClosed = true;
const PASS = { code: 0, stdout: '', stderr: '' };
const TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

function deny(reason, env) {
  const msg = `UKit security batch guard: write refused (${reason}). An approved remediation batch is active; only files in its allowlist that are not protected may be edited.`;
  return {
    code: env.UKIT_HOOK_CHAIN_RUNNER ? 2 : 0,
    stdout: `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: msg } })}\n`,
    stderr: `BLOCKED: ${msg}\n`,
  };
}

export async function runHook(ctx) {
  const env = ctx?.env || process.env;
  const root = env.CLAUDE_PROJECT_DIR || ctx?.projectRoot || process.cwd();
  try { fs.statSync(path.join(root, '.ukit', 'storage', 'security', 'active-batch.json')); } catch { return PASS; }
  try {
    const p = ctx?.payload || {};
    if (!TOOLS.has(p.tool_name)) return PASS;
    const i = p.tool_input || {};
    const targets = [i.file_path || i.notebook_path || i.path, ...(Array.isArray(i.paths) ? i.paths : [])].filter(Boolean); // omp multi-path edits: every path is checked
    if (!targets.length) return deny('no-target-path', env);
    const deadlineMs = Number(ctx?.deadlineMs) > 0 ? Number(ctx.deadlineMs) : 8000; // deadline contract: bound the import
    const timer = new Promise((resolve) => setTimeout(() => resolve(null), Math.max(500, deadlineMs - 1000)).unref());
    const mod = await Promise.race([import(pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ukit', 'security', 'batch.mjs')).href), timer]);
    if (!mod) return deny('guard-timeout', env);
    for (const target of targets) { const r = mod.checkWrite(root, target); if (!r.allowed) return deny(r.reason, env); }
    return PASS;
  } catch (e) {
    return deny(`guard-error:${String(e?.code || e?.name || 'error').slice(0, 40)}`, env);
  }
}
