import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

// Post-edit diagnostics (SPEC §7 — CI-206). Cheap checks over dirty paths:
// `node --check` for .js/.mjs/.cjs, `JSON.parse` for .json. Everything else is
// skipped silently. Never throws: missing files, spawn failures and timeouts
// degrade to a `severity:'warning'` entry or are skipped — the caller always
// gets a (possibly empty) normalized diagnostics list.

const SYNTAX_EXTENSIONS = new Set(['.js', '.mjs', '.cjs']);
const MAX_DIAGNOSTICS = 50;

function parseCheckLine(stderr) {
  const lines = String(stderr ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return { message: 'syntax check failed', line: null };
  // `node --check` stderr opens with `<file>:<line>` then the offending source
  // line and a caret; the real error is the first *Error line below that.
  const errorLine = lines.find((l) => /\b\w*Error\b/.test(l));
  const lineMatch = lines[0].match(/:(\d+)\s*$/);
  return {
    message: errorLine ?? lines[0],
    line: lineMatch ? Number.parseInt(lineMatch[1], 10) : null,
  };
}

async function checkJson(rootDir, relPath) {
  let content;
  try {
    content = await fs.readFile(path.join(rootDir, relPath), 'utf8');
  } catch {
    return null; // missing file → skip
  }
  try {
    JSON.parse(content);
    return null;
  } catch (error) {
    const message = error?.message ?? String(error);
    const match = message.match(/position (\d+)/i);
    const diag = { file: relPath, severity: 'error', message, source: 'json' };
    if (match) {
      const offset = Number.parseInt(match[1], 10);
      const line = content.slice(0, offset).split('\n').length;
      if (Number.isFinite(line) && line > 0) diag.line = line;
    }
    return diag;
  }
}

async function checkSyntax(rootDir, relPath, timeoutMs, spawn) {
  const absPath = path.join(rootDir, relPath);
  try {
    await fs.access(absPath);
  } catch {
    return null; // missing file → skip
  }
  let result;
  try {
    result = spawn(process.execPath, ['--check', absPath], {
      timeout: timeoutMs,
      encoding: 'utf8',
      maxBuffer: 1024 * 1024,
    });
  } catch (error) {
    return { file: relPath, severity: 'warning', message: `spawn failed: ${error?.message ?? error}`, source: 'syntax' };
  }
  if (!result || typeof result !== 'object') {
    return { file: relPath, severity: 'warning', message: 'spawn failed: no result', source: 'syntax' };
  }
  const timedOut = result.signal === 'SIGTERM' || result.error?.code === 'ETIMEDOUT';
  if (timedOut) {
    return { file: relPath, severity: 'warning', message: `syntax check timed out after ${timeoutMs}ms`, source: 'syntax' };
  }
  if (result.error) {
    return { file: relPath, severity: 'warning', message: `spawn failed: ${result.error.message}`, source: 'syntax' };
  }
  if (result.status === 0) return null;
  const { message, line } = parseCheckLine(result.stderr || result.stdout);
  const diag = { file: relPath, severity: 'error', message, source: 'syntax' };
  if (line !== null) diag.line = line;
  return diag;
}

/**
 * runDiagnostics(projectRoot, relPaths, { timeoutMs?, maxFiles? })
 *   → [{ file, severity:'error'|'warning', message, line?, source:'syntax'|'json' }]
 *
 * Deterministic order (input order preserved); capped at `maxFiles` inputs and
 * MAX_DIAGNOSTICS total entries. `_spawn` is a test seam for timeout injection.
 */
export async function runDiagnostics(projectRoot, relPaths, {
  timeoutMs = 8000,
  maxFiles = 50,
  _spawn = spawnSync,
} = {}) {
  const rootDir = path.resolve(projectRoot ?? process.cwd());
  const diagnostics = [];
  const inputs = (Array.isArray(relPaths) ? relPaths : [])
    .filter((p) => typeof p === 'string' && p.length > 0)
    .slice(0, Math.max(0, maxFiles));

  for (const relPath of inputs) {
    if (diagnostics.length >= MAX_DIAGNOSTICS) break;
    const ext = path.posix.extname(relPath.replace(/\\/g, '/')).toLowerCase();
    let diag = null;
    if (ext === '.json') {
      diag = await checkJson(rootDir, relPath);
    } else if (SYNTAX_EXTENSIONS.has(ext)) {
      diag = await checkSyntax(rootDir, relPath, timeoutMs, _spawn);
    }
    if (diag) diagnostics.push(diag);
  }
  return diagnostics;
}
