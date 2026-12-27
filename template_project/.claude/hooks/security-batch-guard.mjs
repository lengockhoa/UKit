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

// apply_patch (omp/codex) carries its targets in the patch body, not in a path field.
// Returns every target; null means the body is patch-like but a target could not be parsed (fail closed).
function patchTargets(i) {
  const bodies = ['input', 'patch'].map((k) => i[k]).filter((v) => typeof v === 'string' && v);
  const out = [];
  for (const body of bodies) {
    const lines = body.split(/\r?\n/);
    const found = [];
    for (const line of lines) {
      const m = /^\*\*\* (?:Update File|Add File|Delete File|Move to):\s*(.+?)\s*$/.exec(line);
      if (m) { found.push(m[1]); continue; }
      // a header-looking line we do not recognise exactly (indented, odd spacing) could be honoured by a lenient applier: fail closed
      if (/^\s*\*\*\*\s*(?:Update|Add|Delete|Move)\b/i.test(line)) return null;
    }
    if (!found.length) { // omp hashline: `[PATH#TAG]` section headers and `MV DEST` ops; body rows start with `+`
      const sections = lines.map((l) => /^\[(.+?)(?:#[0-9A-Fa-f]{4})?\]\s*$/.exec(l)?.[1]).filter(Boolean);
      if (sections.length) found.push(...sections, ...lines.map((l) => /^MV[ \t]+(.+?)\s*$/.exec(l)?.[1]).filter(Boolean));
    }
    if (!found.length) { // unified-diff style only when there is no `***` header (a removed `-- x` line would look like `--- x`)
      for (const line of lines) {
        const m = /^(?:---|\+\+\+) (?:[ab]\/)?([^\t]+?)\s*$/.exec(line);
        if (m && m[1] !== '/dev/null') found.push(m[1]);
        const d = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
        if (d) found.push(d[1], d[2]);
      }
    }
    const patchLike = /^\*\*\* (?:Begin Patch|Update File|Add File|Delete File)|^(?:diff --git |--- |\+\+\+ )/m.test(body);
    if (patchLike && !found.length) return null;
    out.push(...found);
  }
  return out;
}

export async function runHook(ctx) {
  const env = ctx?.env || process.env;
  const root = env.CLAUDE_PROJECT_DIR || ctx?.projectRoot || process.cwd();
  try { fs.statSync(path.join(root, '.ukit', 'storage', 'security', 'active-batch.json')); } catch { return PASS; }
  try {
    const p = ctx?.payload || {};
    if (!TOOLS.has(p.tool_name)) return PASS;
    const i = p.tool_input || {};
    const fromPatch = patchTargets(i);
    if (fromPatch === null) return deny('unparseable-patch', env);
    const targets = [i.file_path || i.notebook_path || i.path, ...(Array.isArray(i.paths) ? i.paths : []), ...fromPatch].filter(Boolean); // omp multi-path edits + patch-body targets: every path is checked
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
