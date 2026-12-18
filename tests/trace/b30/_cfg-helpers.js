// Shared b30 lane-cfg helpers (no test cases here): the static transitive enumeration of config.json
// read sites reachable from the named modules, temp project roots, and a child-process fs recorder
// preload for driving real CLI entry points (node --require). No synthetic config key is ever created.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

const dirs = [];
export const mkTmp = (prefix = 'ukit-b30cfg-') => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  dirs.push(d);
  return d;
};
export const cleanTmp = () => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); };

export const configJsonPath = (root) => path.join(root, '.ukit', 'storage', 'config.json');
/** Write the project's real .ukit/storage/config.json (real shipped keys only). */
export const setRealConfig = (root, obj) => {
  const f = configJsonPath(root);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(obj));
};

// ── static transitive enumeration ────────────────────────────────────────────
// Walk the real import graph of the named entry modules and list every source line that reads a
// config.json file. Over-approximating on purpose: a comment or an existsSync mention still counts
// as a site, so an exact expected-set assertion stays honest. The walker covers the repo's REAL
// import forms (audit b30 fix round):
//   - static import/export-from/side-effect + literal dynamic import()/require()
//   - NON-LITERAL dynamic imports: `import(new URL('./x.mjs', import.meta.url).href)` and
//     `import(pathToFileURL(path.join(rootDir, 'a/b.mjs')).href)` (relative fragments resolve
//     against the importing file, bare repo-relative fragments against the repo root)
//   - config-path-then-read INDIRECTION: a line that binds a config.json path into a config-named
//     identifier (const configPath = path.join(...), configPath: path.join(...)) is itself a site,
//     and any later line reading that identifier (or the buildRuntimePaths().configPath property
//     pattern) is a site even though it carries no config.json literal
//   - multi-line calls: a readFile( whose path.join(..., 'config.json') argument sits on the next
//     physical line is one logical site (observability-emit.mjs loadEmitConfig shape)
const BUILTIN = /^node:/;
function resolveSpec(fromDir, spec, allowBare = false) {
  if (!allowBare && !spec.startsWith('.') && !spec.startsWith('/')) return null;
  const p = path.resolve(fromDir, spec);
  for (const c of [p, `${p}.mjs`, `${p}.js`, `${p}.cjs`, path.join(p, 'index.mjs'), path.join(p, 'index.js')]) {
    try { if (fs.statSync(c).isFile()) return c; } catch { /* next candidate */ }
  }
  return null;
}
const IMPORT_RE = /(?:^|\n)\s*(?:import|export)[^'"]*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)/g;

// every `import(<expr>)` call's full expression (balanced-paren walk), literal or not
function dynamicImportExprs(src) {
  const exprs = [];
  const re = /import\s*\(/g;
  let m;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length;
    const start = i;
    let depth = 1;
    while (i < src.length && depth > 0) {
      const c = src[i];
      if (c === '(') depth++;
      else if (c === ')') depth--;
      i++;
    }
    exprs.push(src.slice(start, i - 1));
  }
  return exprs;
}

// specifier candidates from one dynamic-import expression: a bare literal, a new URL(...) first
// argument, and any quoted path-like fragment (rootDir-style joins resolve against the repo root)
function specsFromDynExpr(expr, fromDir, repoRoot) {
  const out = [];
  const bare = expr.match(/^\s*['"]([^'"]+)['"]\s*$/);
  if (bare) { out.push({ spec: bare[1], dir: fromDir }); return out; }
  const url = expr.match(/new\s+URL\s*\(\s*['"]([^'"]+)['"]/);
  if (url) out.push({ spec: url[1], dir: fromDir });
  for (const frag of expr.matchAll(/['"]([^'"\s]+\.(?:mjs|js|cjs))['"]/g)) {
    const s = frag[1];
    if (s.startsWith('.')) out.push({ spec: s, dir: fromDir, bare: false });
    else out.push({ spec: s.replace(/^\//, ''), dir: repoRoot, bare: true });
  }
  return out;
}

// blank out comments, string/template/REGEX literal contents (length-preserving) so paren-depth
// math sees only real code. Regex literals matter: an unstripped /...([[(].../gm leaves an unbalanced
// paren that would merge whole file regions into one logical line and collapse distinct sites.
function stripSource(src) {
  const lines = src.split('\n');
  const out = [];
  let inBlock = false;
  let prevChar = '';   // last meaningful code char seen (across lines)
  let prevWord = '';   // identifier immediately before the current position
  const REGEX_PREV = /[({[,;=:!&|?+\-*%^~<>]/;
  const REGEX_WORDS = /^(?:return|typeof|case|in|of|delete|void|new|do|else|await|yield)$/;
  for (const line of lines) {
    let res = '';
    let i = 0;
    let quote = null;
    let esc = false;
    while (i < line.length) {
      const c = line[i];
      const n = line[i + 1];
      if (inBlock) {
        if (c === '*' && n === '/') { inBlock = false; res += '  '; i += 2; } else { res += ' '; i++; }
        continue;
      }
      if (quote) {
        if (esc) { esc = false; res += ' '; i++; continue; }
        if (c === '\\') { esc = true; res += ' '; i++; continue; }
        if (c === quote) { quote = null; res += ' '; i++; continue; }
        res += ' '; i++; continue;
      }
      if (c === '/' && n === '/') { res += ' '.repeat(line.length - i); break; }
      if (c === '/' && n === '*') { inBlock = true; res += '  '; i += 2; continue; }
      if (c === '"' || c === "'" || c === '`') { quote = c; res += ' '; i++; prevWord = ''; continue; }
      if (c === '/' && (REGEX_PREV.test(prevChar) || prevChar === '' || REGEX_WORDS.test(prevWord))) {
        // regex literal: consume to the closing / (char classes and escapes honored)
        let j = i + 1;
        let inCls = false;
        let rEsc = false;
        let closed = false;
        while (j < line.length) {
          const rc = line[j];
          if (rEsc) { rEsc = false; }
          else if (rc === '\\') rEsc = true;
          else if (inCls) { if (rc === ']') inCls = false; }
          else if (rc === '[') inCls = true;
          else if (rc === '/') { closed = true; break; }
          j++;
        }
        if (closed) {
          res += ' '.repeat(j + 1 - i);
          i = j + 1;
          while (i < line.length && /[a-z]/i.test(line[i])) { res += ' '; i++; }
          prevChar = '0'; prevWord = ''; // a regex is a value: division may follow
          continue;
        }
        // unclosed on this line: treat as plain slash (division) — regex literals never span lines
      }
      if (!/\s/.test(c)) {
        prevChar = c;
        prevWord = /[A-Za-z0-9_$]/.test(c) ? prevWord + c : '';
      } else if (prevWord && !/[A-Za-z0-9_$]/.test(c)) {
        // keep prevWord across spaces so `return /re/` and `typeof /re/` are seen
      }
      res += c;
      i++;
    }
    out.push(res);
  }
  return out;
}

// one logical line per balanced statement: physical lines are joined while paren/bracket depth > 0
// (computed on comment/string/regex-stripped code), each keeping its physical line numbers
function logicalLines(src) {
  const lines = src.split('\n');
  const stripped = stripSource(src);
  const out = [];
  let buf = [];
  let nums = [];
  let depth = 0;
  lines.forEach((line, i) => {
    buf.push(line);
    nums.push(i + 1);
    // paren/bracket depth only: joining braces would merge whole function bodies into one logical
    // line and collapse several distinct read sites into the first one
    for (const c of stripped[i]) {
      if (c === '(' || c === '[') depth++;
      else if (c === ')' || c === ']') depth = Math.max(0, depth - 1);
    }
    if (depth <= 0) {
      out.push({ text: buf.join('\n'), nums: [...nums] });
      buf = []; nums = []; depth = 0;
    }
  });
  if (buf.length) out.push({ text: buf.join('\n'), nums });
  return out;
}

const READ_KW = /read|Read|JSON\.parse|exists/i;
// the real file literal — not 'tsconfig.json' or other <prefix>config.json cousins (word-char lookbehind)
const CFG_JSON = /(?<![A-Za-z0-9_])config\.json/i;

/**
 * enumerateConfigSites(repoRoot, [entry, ...]) -> { files: [rel...], sites: [{file, line, text}] }
 * sites are the config.json read sites over the whole transitively reachable module graph.
 */
export function enumerateConfigSites(repoRoot, entries) {
  const visited = new Map();
  const walk = (file) => {
    if (visited.has(file)) return;
    let src;
    try { src = fs.readFileSync(file, 'utf8'); } catch { return; }
    visited.set(file, src);
    const fromDir = path.dirname(file);
    let m;
    IMPORT_RE.lastIndex = 0;
    while ((m = IMPORT_RE.exec(src))) {
      const spec = m[1] || m[2] || m[3];
      if (!spec || BUILTIN.test(spec)) continue;
      const r = resolveSpec(fromDir, spec);
      if (r) walk(r);
    }
    for (const expr of dynamicImportExprs(src)) {
      for (const { spec, dir, bare } of specsFromDynExpr(expr, fromDir, repoRoot)) {
        if (!spec || BUILTIN.test(spec)) continue;
        const r = resolveSpec(dir, spec, bare);
        if (r) walk(r);
      }
    }
  };
  for (const e of entries) walk(path.resolve(repoRoot, e));

  // pass 1: identifiers that a config.json path is bound into (configPath = path.join(...,
  // 'config.json') / configPath: path.join(..., 'config.json')) — the indirection carriers
  const boundNames = new Set();
  for (const [, src] of visited) {
    for (const line of src.split('\n')) {
      if (!CFG_JSON.test(line) || !/path\.(?:join|resolve)/.test(line)) continue;
      for (const bm of line.matchAll(/([A-Za-z_$][\w$]*)\s*[:=][^=]/g)) {
        if (/config|cfg/i.test(bm[1]) && /(?:Path|File|Url|path|file|url)$/.test(bm[1])) boundNames.add(bm[1]);
      }
    }
  }
  const boundRe = boundNames.size ? new RegExp(`\\b(?:${[...boundNames].join('|')})\\b`) : null;

  // pass 2: site lines (on logical lines, so multi-line read calls count as one site)
  const sites = [];
  const seen = new Set();
  for (const [f, src] of visited) {
    const rel = path.relative(repoRoot, f).split(path.sep).join('/');
    for (const ll of logicalLines(src)) {
      const hasCfg = CFG_JSON.test(ll.text);
      const reads = READ_KW.test(ll.text);
      const boundName = ll.text.match(/[A-Za-z_$][\w$]*\s*[:=][^=]/);
      const isBinding = hasCfg && /path\.(?:join|resolve)/.test(ll.text) && boundName;
      const indirect = !hasCfg && reads && boundRe && boundRe.test(ll.text);
      if (!hasCfg && !indirect) continue;
      if (!(reads || (hasCfg && isBinding) || indirect)) continue;
      const cfgLine = ll.nums.find((n) => CFG_JSON.test(src.split('\n')[n - 1])) ?? ll.nums[0];
      const line = reads || indirect ? (indirect ? ll.nums[0] : cfgLine) : cfgLine;
      const key = `${rel}:${line}`;
      if (seen.has(key)) continue;
      seen.add(key);
      sites.push({ file: rel, line, text: (src.split('\n')[line - 1] ?? '').trim().slice(0, 200) });
    }
  }
  sites.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  return { files: [...visited.keys()].map((f) => path.relative(repoRoot, f).split(path.sep).join('/')).sort(), sites };
}

// ── child-process fs recorder (node --require preload) ───────────────────────
// For real CLI entry points run in a child process (allocate-task-worktree.mjs, verify-release.mjs):
// a CJS preload patches the shared builtin fs surface, records every config-looking path and dumps the
// list on exit. Patching require('node:fs') covers ESM named/default imports of the same builtins.
export const makeChildRecorder = (dir) => {
  const out = path.join(dir, 'cfg-child-reads.json');
  const preload = path.join(dir, 'cfg-fs-recorder.cjs');
  fs.writeFileSync(preload, `'use strict';
const fs = require('node:fs');
const OUT = process.env.UKIT_CFG_RECORDER_OUT || '';
const found = [];
const rec = (p) => { try { if (typeof p === 'string' && /config/i.test(String(p))) found.push(String(p)); } catch {} };
for (const name of ['readFileSync', 'readFile', 'existsSync', 'statSync', 'readdirSync', 'realpathSync']) {
  const orig = fs[name];
  if (typeof orig === 'function') fs[name] = function (p, ...a) { rec(p); return orig.call(fs, p, ...a); };
}
try {
  const fsp = require('node:fs/promises');
  for (const name of ['readFile', 'readdir', 'stat', 'realpath']) {
    const orig = fsp[name];
    if (typeof orig === 'function') fsp[name] = function (p, ...a) { rec(p); return orig.call(fsp, p, ...a); };
  }
} catch {}
process.on('exit', () => { try { fs.writeFileSync(OUT, JSON.stringify(found)); } catch {} });
`);
  return { out, preload };
};
export const readChildCfgReads = (out) => {
  try { return JSON.parse(fs.readFileSync(out, 'utf8')); } catch { return null; }
};
