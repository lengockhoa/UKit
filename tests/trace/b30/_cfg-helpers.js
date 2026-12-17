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
// Walk the real import graph (static + dynamic imports/exports) of the named entry modules and list
// every source line that reads a config.json file. Over-approximating on purpose: a comment or an
// existsSync mention still counts as a site, so an exact expected-set assertion stays honest.
const BUILTIN = /^node:/;
function resolveSpec(fromFile, spec) {
  if (!spec.startsWith('.') && !spec.startsWith('/')) return null;
  const p = path.resolve(path.dirname(fromFile), spec);
  for (const c of [p, `${p}.mjs`, `${p}.js`, `${p}.cjs`, path.join(p, 'index.mjs'), path.join(p, 'index.js')]) {
    try { if (fs.statSync(c).isFile()) return c; } catch { /* next candidate */ }
  }
  return null;
}
const IMPORT_RE = /(?:^|\n)\s*(?:import|export)[^'"]*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)/g;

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
    let m;
    IMPORT_RE.lastIndex = 0;
    while ((m = IMPORT_RE.exec(src))) {
      const spec = m[1] || m[2] || m[3];
      if (!spec || BUILTIN.test(spec)) continue;
      const r = resolveSpec(file, spec);
      if (r) walk(r);
    }
  };
  for (const e of entries) walk(path.resolve(repoRoot, e));
  const sites = [];
  for (const [f, src] of visited) {
    src.split('\n').forEach((line, i) => {
      if (/config\.json/i.test(line) && /read|Read|JSON\.parse|exists/i.test(line)) {
        sites.push({ file: path.relative(repoRoot, f).split(path.sep).join('/'), line: i + 1, text: line.trim().slice(0, 200) });
      }
    });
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
