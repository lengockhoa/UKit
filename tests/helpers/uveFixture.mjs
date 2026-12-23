// Synthetic project + index for UVE tests (no real repo index, no runner).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { recordEnvironment } from '../../template_project/.claude/ukit/index/uve.mjs';

export function makeProject(files, { generatedAhead = 5000 } = {}) {
  const root = fs.mkdtempSync(path.join(process.env.UKIT_TEST_TMPDIR || os.tmpdir(), 'uve-'));
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  for (const [rel, text] of Object.entries(files)) write(rel, text);
  // The checkpoint a native answer speaks of was stored after a passing run in this environment, so that run left its record.
  const index = () => { const idx = buildIndex(root, generatedAhead); recordEnvironment(root, universeOf(root), { index: idx }); return idx; };
  return { root, write, cleanup: () => fs.rmSync(root, { recursive: true, force: true }), index };
}

function walk(root, dir = '', out = []) {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.name === '.ukit' || e.name === '.git') continue;
    if (e.isDirectory()) walk(root, rel, out); else if (e.isFile()) out.push(rel); // links are not indexed
  }
  return out;
}

export function buildIndex(root, generatedAhead = 5000) {
  const all = walk(root);
  const imports = [];
  const re = /(?:import\s[^'"]*?from\s*|import\s*\(\s*|export\s[^'"]*?from\s*|require\s*\(\s*|import\s+)(['"])([^'"]+)\1/g;
  for (const f of all.filter((x) => /\.[cm]?js$/.test(x))) {
    const t = fs.readFileSync(path.join(root, f), 'utf8');
    for (const m of t.matchAll(re)) imports.push({ from: f, to: m[2], kind: 'import' });
  }
  const files = all.map((f) => ({ filePath: f, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex') }));
  const generatedAt = new Date(Date.now() + generatedAhead).toISOString();
  return { ok: true, meta: { schemaVersion: 1, generatedAt }, generatedAtMs: Date.parse(generatedAt), imports, files, testsMap: [] };
}

export const universeOf = (root) => walk(root).filter((f) => /\.test\.[cm]?js$/.test(f)).sort();

export const BASIC = {
  'src/leaf.js': 'export const leaf = 1;\n',
  'src/mid.js': "import { leaf } from './leaf.js';\nexport const mid = leaf + 1;\n",
  'src/top.js': "import { mid } from './mid.js';\nexport const top = mid + 1;\n",
  'src/other.js': 'export const other = 1;\n',
  'tests/a.test.js': "import { leaf } from '../src/leaf.js';\n",
  'tests/b.test.js': "import { top } from '../src/top.js';\n",
  'tests/c.test.js': "import { other } from '../src/other.js';\n",
  'tests/d.test.js': '// standalone\n',
};

// A native-authority impact answer that proves every listed test unaffected (the JS closure may still demand more).
export const nativeProvesAll = (universe, extra = {}) => ({ ok: true, backend: 'native', authority: 'native', uncertain: false, reasons: [], plan: { kind: 'candidate-plan', fullRequired: false, affectedTests: [] }, provenUnaffected: [...universe], producerVersion: '0.0.0-test', protocol: 2, ...extra });
// buildPlan with a native stub that vouches for the whole universe (tests of the closure/accounting logic).
export const withNative = (buildPlan) => (args) => buildPlan({ impact: nativeProvesAll(args.universe), ...args });
