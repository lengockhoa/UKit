#!/usr/bin/env node
// Repeatable, dependency-free dead-module audit (V5-13). Builds the static import graph
// (ESM import / export-from / dynamic import('literal') / CJS require('literal')) from production
// entry points and lists src/ modules unreachable from any of them. Tests are NOT entries.
// Entries: package.json bin/main/exports targets, bin/**, scripts/**, template_project/** code,
// and any repo file path cited by hook/settings JSON manifests.
// Usage: node scripts/audit/dead-modules.mjs [--json] [--strict]   (exit 0 unless --strict and unreachable found)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SKIP = new Set(['node_modules', '.git', '.cache', '.ukit', 'coverage']);
const CODE = /\.(?:m?js|cjs)$/;
export const SPEC = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\(\s*)['"]([^'"]+)['"]/g;

export function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (CODE.test(e.name) || e.name === 'ukit') out.push(p);
  }
  return out;
}

export function resolveSpec(from, spec) {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(from), spec);
  for (const c of [base, `${base}.js`, `${base}.mjs`, `${base}.cjs`, path.join(base, 'index.js')]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

function collectStrings(v, out = []) {
  if (typeof v === 'string') out.push(v);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) collectStrings(x, out);
  return out;
}

function manifestEntries(root) {
  const found = new Set();
  const texts = [];
  const pkgPath = path.join(root, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      texts.push(...collectStrings([pkg.bin, pkg.main, pkg.exports]));
    } catch { /* ignore malformed package.json */ }
  }
  const tp = path.join(root, 'template_project');
  const scan = (d) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) scan(p);
      else if (/\.json$/.test(e.name)) texts.push(fs.readFileSync(p, 'utf8'));
    }
  };
  scan(tp);
  scan(path.join(root, 'manifests'));
  for (const t of texts) {
    for (const m of t.matchAll(/[\w@./${}-]*?((?:src|bin|scripts|template_project)\/[\w./-]+\.(?:m?js|cjs))/g)) {
      const f = path.join(root, m[1]);
      if (fs.existsSync(f)) found.add(f);
    }
    if (/^\.?\/?(?:bin|src|scripts)\//.test(t)) {
      const f = path.join(root, t);
      if (fs.existsSync(f) && fs.statSync(f).isFile()) found.add(f);
    }
  }
  return [...found];
}

const STR_PATH = /['"`]([^'"`\n]*\.(?:m?js|cjs))['"`]/g;
const JOIN_CALL = /path\.(?:join|resolve)\(([^)\n]*)\)/g;

// Rare live callers the static walker cannot follow: a src module named by a string literal
// (repo-root "src/x.js" or file-relative "./x.js"), by path.join/resolve('..','x.js') segments,
// or by a template literal "./cmd/${name}.js" (-> every module in that directory).
function stringTargets(root, from, str, srcAbs) {
  const dyn = str.indexOf('${');
  const rest = dyn >= 0 ? str.slice(0, dyn) : str;
  const bases = [path.resolve(path.dirname(from), rest), path.resolve(root, rest)];
  const hits = [];
  for (const f of srcAbs) {
    if (dyn >= 0 ? bases.some((b) => f.startsWith(b)) : bases.includes(f)) hits.push(f);
  }
  return hits;
}

function grapher(root, src) {
  const edges = (f, withStrings = false) => {
    const out = new Set();
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(SPEC)) {
      const r = resolveSpec(f, m[1]);
      if (r) out.add(r);
    }
    if (!withStrings) return out;
    // Rare live callers the static walker cannot follow: string-referenced paths.
    for (const m of text.matchAll(STR_PATH)) {
      for (const h of stringTargets(root, f, m[1], src)) if (h !== f) out.add(h);
    }
    for (const m of text.matchAll(JOIN_CALL)) {
      const parts = [...m[1].matchAll(/['"]([^'"]*)['"]/g)].map((x) => x[1]);
      for (const h of stringTargets(root, f, parts.join('/'), src)) if (h !== f) out.add(h);
    }
    return out;
  };
  return (starts, withStrings = false) => {
    const seen = new Set(starts);
    const q = [...starts];
    while (q.length) for (const n of edges(q.pop(), withStrings)) if (!seen.has(n)) { seen.add(n); q.push(n); }
    return seen;
  };
}

// Static call graph from chosen entry files (repo-relative), for comparison with an observed runtime trace:
// returns the repo-relative code files the static walker reaches (imports only, or + string references).
export function staticReach(root, entryRels, { withStrings = false } = {}) {
  const src = walk(path.join(root, 'src')).filter((f) => CODE.test(f));
  const reach = grapher(root, src);
  const starts = entryRels.map((r) => path.join(root, r)).filter((f) => fs.existsSync(f));
  return [...reach(starts, withStrings)].map((f) => path.relative(root, f).split(path.sep).join('/')).sort();
}

export function analyze(root = ROOT) {
  const group = (d) => walk(path.join(root, d));
  const src = group('src').filter((f) => CODE.test(f));
  const entries = new Set([
    ...group('bin'), ...group('scripts'), ...group('template_project'), ...manifestEntries(root),
  ]);
  const tests = new Set(group('tests'));
  const reach = grapher(root, src);
  const prod = reach(entries);
  const prodStr = reach(entries, true);
  const withTests = reach([...entries, ...tests]);
  const rel = (f) => path.relative(root, f).split(path.sep).join('/');
  const unreachable = [];
  const testOnly = [];
  const stringReferenced = [];
  for (const f of src) {
    if (prod.has(f)) continue;
    // A string-referenced module has a rare live caller: never "unreachable"/removable.
    if (prodStr.has(f)) stringReferenced.push(rel(f));
    if (withTests.has(f)) testOnly.push(rel(f));
    else if (!prodStr.has(f)) unreachable.push(rel(f));
  }
  return {
    entries: entries.size, srcModules: src.length, unreachable: unreachable.sort(),
    testOnly: testOnly.sort(), stringReferenced: stringReferenced.sort(),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = analyze();
  const flagged = [...r.unreachable, ...r.testOnly];
  console.log(JSON.stringify(r, null, 2));
  if (!process.argv.includes('--json')) {
    console.log(`\nunreachable from production entries (${flagged.length}; ${r.testOnly.length} referenced only by tests):`);
    for (const o of r.unreachable) console.log(`  ${o}`);
    for (const o of r.testOnly) console.log(`  ${o}  (tests only)`);
  }
  if (process.argv.includes('--strict') && flagged.length) process.exit(1);
}
