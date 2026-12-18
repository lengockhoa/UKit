#!/usr/bin/env node
// Dependency-free dead-code check: lists src/ modules not reachable (static import, dynamic
// import, re-export, or quoted relative-path string) from bin/, scripts/ and template_project/.
// Modules reachable only from tests/ are reported separately as "test-only".
// Usage: node scripts/dev/dead-code-check.mjs [--json] [--strict]   (--strict: exit 1 on orphans)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SKIP = new Set(['node_modules', '.git', '.cache', '.claude', '.ukit', 'coverage']);
const CODE = /\.(?:m?js|cjs)$/;
const SPEC = /(?:from\s*|import\s*\(\s*|import\s+|require\(\s*)['"]([^'"]+)['"]|['"`]([^'"`\s]*\.(?:m?js|cjs))['"`]/g;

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
  for (const c of [base, `${base}.js`, `${base}.mjs`, path.join(base, 'index.js')]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

export function analyze(root = ROOT) {
  const group = (d) => walk(path.join(root, d));
  const src = group('src').filter((f) => CODE.test(f));
  const entries = [...group('bin'), ...group('scripts'), ...group('template_project')];
  const tests = group('tests');
  const edges = (f) => {
    const out = new Set();
    for (const m of fs.readFileSync(f, 'utf8').matchAll(SPEC)) {
      const r = resolveSpec(f, m[1] ?? m[2]);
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
  // Non-JS references by repo-relative path (manifests/*.yaml, positive package.json entries).
  const nonJs = [];
  const manifests = path.join(root, 'manifests');
  if (fs.existsSync(manifests)) for (const n of fs.readdirSync(manifests)) nonJs.push(fs.readFileSync(path.join(manifests, n), 'utf8'));
  const pkgLines = fs.readFileSync(path.join(root, 'package.json'), 'utf8').split('\n').filter((l) => !/"!/.test(l));
  nonJs.push(pkgLines.join('\n'));
  const nonJsText = nonJs.join('\n');
  const rel = (f) => path.relative(root, f).split(path.sep).join('/');
  const orphans = [];
  const testOnly = [];
  for (const f of src) {
    if (prod.has(f) || nonJsText.includes(rel(f))) continue;
    (withTests.has(f) ? testOnly : orphans).push(rel(f));
  }
  return { orphans: orphans.sort(), testOnly: testOnly.sort() };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { orphans, testOnly } = analyze();
  if (process.argv.includes('--json')) console.log(JSON.stringify({ orphans, testOnly }, null, 2));
  else {
    console.log(`orphans (no importer anywhere): ${orphans.length}`);
    for (const o of orphans) console.log(`  ${o}`);
    console.log(`test-only (reachable only from tests/): ${testOnly.length}`);
    for (const o of testOnly) console.log(`  ${o}`);
  }
  if (process.argv.includes('--strict') && orphans.length) process.exit(1);
}
