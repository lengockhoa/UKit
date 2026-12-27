import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveProjectPathReal } from '../fileOps.js';

// Post-edit diagnostics (SPEC §7 — CI-206). Cheap checks over dirty paths:
// `node --check` for .js/.mjs/.cjs, `JSON.parse` for .json. Everything else is
// skipped silently. Never throws: missing files, spawn failures and timeouts
// degrade to a `severity:'warning'` entry or are skipped — the caller always
// gets a (possibly empty) normalized diagnostics list.
//
// Dirty-set entries are untrusted input (dirty.json can be tampered with):
// any entry that escapes the project root ('../x', absolute, or a symlink /
// symlinked directory resolving outside the realpath'd root) is refused with
// the resolveProjectPathReal guard, and the refusal is reported
// {source:'guard'} rather than silently dropped.
//
// C92-F-06: `timeoutMs` is a TOTAL deadline for the run, not a per-file budget.
// Checks run on async execFile (spawnSync blocked the event loop for the whole
// run, so no caller-side timer could fire). A file whose check loses the
// deadline race is reported {source:'deadline'}, as is a checkable file the
// deadline never let start — a silently short run is the same class of bug as
// the old clamp.

const SYNTAX_EXTENSIONS = new Set(['.js', '.mjs', '.cjs']);
const MAX_DIAGNOSTICS = 50;
const TIMED_OUT = Symbol('timed-out');

const execFileAsync = promisify(execFile);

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

// Files their own tools read as JSONC: comments and trailing commas are valid.
const JSONC_PATH = /(^|\/)((tsconfig|jsconfig)(\.[\w-]+)*\.json|devcontainer\.json|\.vscode\/[^/]+\.json)$/;

// Blank out comments and trailing commas, keeping offsets (so line numbers hold).
function stripJsonc(text) {
  const keepStrings = (re) => (input) => input.replace(re, (match, string) => (
    string ?? match.replace(/[^\n]/g, ' ')
  ));
  const noComments = keepStrings(/("(?:\\.|[^"\\\n])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g)(text);
  return keepStrings(/("(?:\\.|[^"\\\n])*")|,(?=\s*[}\]])/g)(noComments);
}

async function checkJson(absPath, relPath) {
  let content;
  try {
    content = await fs.readFile(absPath, 'utf8');
  } catch {
    return null; // missing file → skip
  }
  try {
    const text = content.charCodeAt(0) === 0xFEFF ? content.slice(1) : content;
    JSON.parse(JSONC_PATH.test(relPath.replace(/\\/g, '/')) ? stripJsonc(text) : text);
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

// Many projects write JSX in plain .js files. Node cannot read it, so its verdict says nothing about the file:
// such a file is skipped like a .jsx one. Only when the refused `<` opens a tag and the file also closes one.
function isJsxInJs(relPath, stderr, content) {
  if (!/\.js$/i.test(relPath) || !/SyntaxError: Unexpected token '<'/.test(stderr)) return false;
  const refusedLine = String(stderr).split('\n')[1] ?? '';
  return /<(?:>|[A-Za-z][\w.:-]*(?=[\s/>]|$))/.test(refusedLine) && /<\/[\w.:-]*\s*>|\/>/.test(content);
}

async function checkSyntax(absPath, relPath, timeoutMs, exec) {
  try {
    await fs.access(absPath);
  } catch {
    return null; // missing file → skip
  }
  try {
    await exec(process.execPath, ['--check', absPath], {
      timeout: timeoutMs,
      encoding: 'utf8',
      maxBuffer: 1024 * 1024,
    });
    return null; // exit 0 → clean
  } catch (error) {
    if (!error || typeof error !== 'object') {
      return { file: relPath, severity: 'warning', message: 'spawn failed: no result', source: 'syntax' };
    }
    // maxBuffer overflow is a spawn failure, not a timeout — execFile kills
    // with SIGTERM for both, so check the buffer code first.
    const hitBuffer = error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' || error.code === 'ENOBUFS';
    const timedOut = !hitBuffer && (error.killed === true || error.signal === 'SIGTERM' || error.code === 'ETIMEDOUT');
    if (timedOut) {
      return { file: relPath, severity: 'warning', message: `syntax check timed out after ${timeoutMs}ms`, source: 'syntax' };
    }
    if (typeof error.code !== 'number') {
      // spawn failure (ENOENT, EACCES, …) — no syntax verdict.
      return { file: relPath, severity: 'warning', message: `spawn failed: ${error.message ?? String(error)}`, source: 'syntax' };
    }
    if (isJsxInJs(relPath, error.stderr ?? '', await fs.readFile(absPath, 'utf8').catch(() => ''))) return null;
    const { message, line } = parseCheckLine(error.stderr || error.stdout);
    const diag = { file: relPath, severity: 'error', message, source: 'syntax' };
    if (line !== null) diag.line = line;
    return diag;
  }
}

function delay(ms) {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    // Never pin the process if the race resolves first.
    t.unref?.();
  });
}

function checkable(relPath) {
  const ext = path.posix.extname(relPath.replace(/\\/g, '/')).toLowerCase();
  return ext === '.json' || SYNTAX_EXTENSIONS.has(ext) ? ext : null;
}

/**
 * runDiagnostics(projectRoot, relPaths, { timeoutMs?, maxFiles?, _exec? })
 *   → [{ file, severity:'error'|'warning', message, line?,
 *        source:'syntax'|'json'|'deadline'|'guard' }]
 *
 * `timeoutMs` bounds the WHOLE run as a total deadline (C92-F-06), never
 * per-file — worst case is timeoutMs plus one in-flight check, not
 * maxFiles × timeoutMs. Files the deadline never let start are reported
 * {source:'deadline'} so a truncated run is visible, and a check that loses
 * its deadline race reports the same. Deterministic order (input order
 * preserved); capped at `maxFiles` inputs and MAX_DIAGNOSTICS entries.
 * `_exec` is a test seam: promisified execFile shape — (file, args, opts) →
 * Promise<{stdout, stderr}> — and must honor opts.timeout.
 */
export async function runDiagnostics(projectRoot, relPaths, {
  timeoutMs = 8000,
  maxFiles = 50,
  _exec = execFileAsync,
} = {}) {
  const rootDir = path.resolve(projectRoot ?? process.cwd());
  const diagnostics = [];
  const inputs = (Array.isArray(relPaths) ? relPaths : [])
    .filter((p) => typeof p === 'string' && p.length > 0)
    .slice(0, Math.max(0, maxFiles));
  const deadline = Date.now() + Math.max(0, timeoutMs);

  for (const relPath of inputs) {
    if (diagnostics.length >= MAX_DIAGNOSTICS) break;
    const ext = checkable(relPath);
    if (!ext) continue; // unchecked extensions stay silent — no entry at all
    // Resolve containment post-realpath: a dirty entry that is a symlink (or
    // resolves through a symlinked directory) to outside content passes the
    // lexical check yet reads out-of-tree bytes — refuse it here.
    const resolved = await resolveProjectPathReal(rootDir, relPath);
    if (!resolved) {
      // Tampered dirty.json entry ('../x.json', '/abs', symlink escape) —
      // never read outside the project root, and report the refusal so a
      // hostile/dirty entry is visible rather than silently dropped.
      diagnostics.push({
        file: relPath,
        severity: 'warning',
        message: 'refused: path escapes project root',
        source: 'guard',
      });
      continue;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      diagnostics.push({
        file: relPath,
        severity: 'warning',
        message: 'skipped: total diagnostics budget exhausted',
        source: 'deadline',
      });
      continue;
    }
    let check;
    if (ext === '.json') {
      check = checkJson(resolved, relPath);
    } else {
      // The slice of the total budget left for this file — the last file in
      // a nearly-spent budget cannot overrun the deadline on its own.
      check = checkSyntax(resolved, relPath, remaining, _exec);
    }
    check.catch(() => {}); // late rejection after a lost race must never be unhandled
    let diag;
    try {
      diag = await Promise.race([check, delay(remaining).then(() => TIMED_OUT)]);
    } catch (error) {
      // Contract: never throws — an internal check failure degrades to a
      // warning entry rather than propagating.
      diag = {
        file: relPath,
        severity: 'warning',
        message: `check failed: ${error?.message ?? String(error)}`,
        source: ext === '.json' ? 'json' : 'syntax',
      };
    }
    if (diag === TIMED_OUT) {
      diag = {
        file: relPath,
        severity: 'warning',
        message: 'check cut off at total diagnostics deadline',
        source: 'deadline',
      };
    }
    if (diag) diagnostics.push(diag);
  }
  return diagnostics;
}
