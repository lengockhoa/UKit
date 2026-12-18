#!/usr/bin/env node
// V5-13: trace one suspected duplicate (a src/ twin of a shipped template module) BEFORE choosing the canonical
// implementation or deleting anything: which file holds the logic, which production callers import the twin,
// which tests import it, and what must happen first. Read-only; never edits a file.
// Usage: node scripts/audit/twin-trace.mjs <repo-relative-twin.js> [--json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { walk, resolveSpec, SPEC } from './dead-modules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REEXPORT = /^export\s+(?:\*|\{[^}]*\})\s+from\s+'([^']+)';\s*$/gm;

export function traceTwin(root, twinRel) {
  const twinAbs = path.join(root, twinRel);
  const text = fs.readFileSync(twinAbs, 'utf8');
  const rel = (f) => path.relative(root, f).split(path.sep).join('/');
  const targets = [...text.matchAll(REEXPORT)].map((m) => resolveSpec(twinAbs, m[1])).filter(Boolean);
  const rest = text.replace(REEXPORT, '').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').trim();
  const out = { twin: twinRel, canonical: targets.map(rel), pureReexport: targets.length > 0 && rest === '', callers: [], canonicalCallers: [], tests: [], verdict: 'not-a-twin' };
  if (!targets.length) return out;
  const targetSet = new Set(targets);
  for (const dir of ['bin', 'src', 'scripts', 'template_project', 'tests']) {
    for (const f of walk(path.join(root, dir))) {
      if (f === twinAbs) continue;
      const imports = [...fs.readFileSync(f, 'utf8').matchAll(SPEC)].map((m) => resolveSpec(f, m[1])).filter(Boolean);
      if (imports.includes(twinAbs)) (dir === 'tests' ? out.tests : out.callers).push(rel(f));
      else if (dir !== 'tests' && imports.some((i) => targetSet.has(i))) out.canonicalCallers.push(rel(f));
    }
  }
  out.verdict = !out.pureReexport ? 'wrapper-has-own-logic'
    : out.callers.length ? 'rewire-callers-first'
      : out.tests.length ? 'repoint-tests-first' : 'removable';
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  if (!target) { console.error('usage: twin-trace.mjs <repo-relative-twin.js> [--json]'); process.exit(2); }
  const r = traceTwin(ROOT, target);
  console.log(process.argv.includes('--json') ? JSON.stringify(r, null, 2) : `${r.twin}: ${r.verdict} (canonical ${r.canonical.join(', ') || 'none'}; ${r.callers.length} production callers, ${r.tests.length} tests)`);
}
