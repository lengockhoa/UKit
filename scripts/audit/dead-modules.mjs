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
const SKIP = new Set(['node_modules', '.git', '.cache', '.claude', '.ukit', 'coverage']);
const CODE = /\.(?:m?js|cjs)$/;
const SPEC = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\(\s*)['"]([^'"]+)['"]/g;

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (CODE.test(e.name) || e.name === 'ukit') out.push(p);
  }
  return out;
}

function resolveSpec(from, spec) {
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

export function analyze(root = ROOT) {
  const group = (d) => walk(path.join(root, d));
  const src = group('src').filter((f) => CODE.test(f));
  const entries = new Set([
    ...group('bin'), ...group('scripts'), ...group('template_project'), ...manifestEntries(root),
  ]);
  const tests = new Set(group('tests'));
  const edges = (f) => {
    const out = new Set();
    for (const m of fs.readFileSync(f, 'utf8').matchAll(SPEC)) {
      const r = resolveSpec(f, m[1]);
      if (r) out.add(r);
    }
    return out;
  };
  const reach = (starts) => {
    const seen = new Set(starts);
    const q = [...starts];
    while (q.length) for (const n of edges(q.pop())) if (!seen.has(n)) { seen.add(n); q.push(n); }
    return seen;
  };
  const prod = reach(entries);
  const withTests = reach([...entries, ...tests]);
  const rel = (f) => path.relative(root, f).split(path.sep).join('/');
  const unreachable = [];
  const testOnly = [];
  for (const f of src) {
    if (prod.has(f)) continue;
    (withTests.has(f) ? testOnly : unreachable).push(rel(f));
  }
  return { entries: entries.size, srcModules: src.length, unreachable: unreachable.sort(), testOnly: testOnly.sort() };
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
