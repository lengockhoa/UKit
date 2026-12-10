// @test-size medium
// Wave 10 (N=2) V5-13: a duplicate is traced to its callers and tests before anything is consolidated or removed,
// distinct callers and distinct proof survive consolidation, and every deletion reconciles to retained proof.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyze } from '../../scripts/audit/dead-modules.mjs';
import { traceTwin } from '../../scripts/audit/twin-trace.mjs';
import { countCases } from '../../scripts/audit/test-speed-inventory.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const tmps = [];
afterEach(() => { while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
function fixture(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w102-'));
  tmps.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), '{}');
  for (const [f, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), body);
  }
  return root;
}
const CANON = 'export const run = () => 1;\n';
const TWIN = "export * from '../../template_project/lib/run.mjs';\n";
const base = { 'template_project/lib/run.mjs': CANON, 'src/dup/run.js': TWIN };

describe('trace a suspected duplicate before choosing a canonical implementation', () => {
  // V5-13 #500
  // V5-13 #488
  it('names the canonical file, every production caller and every test of the twin, and the next safe step', () => {
    const root = fixture({ ...base, 'bin/ukit': "import '../src/dup/run.js';\n", 'scripts/tool.mjs': "import '../src/dup/run.js';\n", 'tests/a.test.js': "import '../src/dup/run.js';\n", 'tests/b.test.js': "import '../src/dup/run.js';\n" });
    const t = traceTwin(root, 'src/dup/run.js');
    expect(t.canonical).toEqual(['template_project/lib/run.mjs']);
    expect(t.pureReexport).toBe(true);
    expect(t.callers.sort()).toEqual(['bin/ukit', 'scripts/tool.mjs']);
    expect(t.tests.sort()).toEqual(['tests/a.test.js', 'tests/b.test.js']);
    expect(t.verdict).toBe('rewire-callers-first');
  });

  // V5-13 #483
  it('separates a duplicate (re-export) from unique behaviour (wrapper with own logic, plain module)', () => {
    const root = fixture({
      ...base,
      'src/dup/wrapper.js': "import { run } from '../../template_project/lib/run.mjs';\nexport * from '../../template_project/lib/run.mjs';\nexport const twice = () => run() * 2;\n",
      'src/dup/unique.js': 'export const u = 7;\n',
    });
    expect(traceTwin(root, 'src/dup/run.js').pureReexport).toBe(true);
    expect(traceTwin(root, 'src/dup/wrapper.js')).toMatchObject({ pureReexport: false, verdict: 'wrapper-has-own-logic' });
    expect(traceTwin(root, 'src/dup/unique.js')).toMatchObject({ verdict: 'not-a-twin', canonical: [] });
  });

  // V5-13 #2
  // V5-13 #123
  it('consolidation keeps every distinct caller and test: the verdict only reaches removable after callers are rewired and tests repointed', () => {
    const files = { ...base, 'bin/ukit': "import '../src/dup/run.js';\n", 'tests/a.test.js': "import '../src/dup/run.js';\n" };
    let root = fixture(files);
    expect(traceTwin(root, 'src/dup/run.js').verdict).toBe('rewire-callers-first');
    // step 1: the production caller is rewired to the canonical module; the distinct test still pins the twin
    fs.writeFileSync(path.join(root, 'bin/ukit'), "import '../template_project/lib/run.mjs';\n");
    const t1 = traceTwin(root, 'src/dup/run.js');
    expect(t1).toMatchObject({ callers: [], tests: ['tests/a.test.js'], verdict: 'repoint-tests-first' });
    expect(t1.canonicalCallers).toEqual(['bin/ukit']);
    // the twin is still reachable-by-test, so it is never reported silently removable by the audit
    expect(analyze(root).testOnly).toContain('src/dup/run.js');
    // step 2: the test is repointed to the canonical module (coverage kept), only then is the twin removable
    fs.writeFileSync(path.join(root, 'tests/a.test.js'), "import '../template_project/lib/run.mjs';\n");
    expect(traceTwin(root, 'src/dup/run.js').verdict).toBe('removable');
    expect(analyze(root).unreachable).toContain('src/dup/run.js');
  });

  // V5-13 #222
  // V5-13 #321
  it('a deletion is reconciled to retained proof: a module with a unique regression test is flagged testOnly, never unreachable', () => {
    const root = fixture({ 'bin/ukit': 'export {};\n', 'src/old/legacy.js': 'export const l = 1;\n', 'src/old/dead.js': 'export const d = 1;\n', 'tests/legacy.test.js': "import '../src/old/legacy.js';\n" });
    const r = analyze(root);
    expect(r.testOnly).toEqual(['src/old/legacy.js']);
    expect(r.unreachable).toEqual(['src/old/dead.js']);
  });

  // V5-13 #163
  it('the real twin of the decision acceptance module delegates to the same function objects, so output and errors are identical', async () => {
    const t = traceTwin(ROOT, 'src/decision/accept.js');
    expect(t.pureReexport).toBe(true);
    const twin = await import('../../src/decision/accept.js');
    const canon = await import(path.join(ROOT, t.canonical[0]));
    const names = Object.keys(canon).filter((k) => typeof canon[k] === 'function');
    expect(names.length).toBeGreaterThan(0);
    for (const k of names) expect(twin[k]).toBe(canon[k]);
  });
});

describe('the repository itself: no twin is deleted or kept without a reason', () => {
  const walkSrc = (d, out = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walkSrc(p, out); else if (/\.js$/.test(e.name)) out.push(p); } return out; };
  const twins = walkSrc(path.join(ROOT, 'src'))
    .map((f) => path.relative(ROOT, f))
    .filter((rel) => /template_project\//.test(fs.readFileSync(path.join(ROOT, rel), 'utf8')))
    .map((rel) => traceTwin(ROOT, rel))
    .filter((t) => t.canonical.length);

  it('every pure src twin still has a production caller or a retained test (nothing is left as an unreferenced duplicate)', () => {
    expect(twins.length).toBeGreaterThan(10);
    const orphans = twins.filter((t) => t.pureReexport && !t.callers.length && !t.tests.length).map((t) => t.twin);
    // such a twin must either be on the audited test-only allow-list (kept shim) or not exist at all
    const r = analyze(ROOT);
    for (const o of orphans) expect(r.testOnly.concat(r.stringReferenced), o).toContain(o);
  });

  it('every twin and its canonical template file exist in the same package tree (a predecessor update copies both)', () => {
    for (const t of twins) {
      expect(fs.existsSync(path.join(ROOT, t.twin)), t.twin).toBe(true);
      for (const c of t.canonical) expect(c.startsWith('template_project/') || c.startsWith('src/') , c).toBe(true);
      for (const c of t.canonical) expect(fs.existsSync(path.join(ROOT, c)), c).toBe(true);
    }
  });
});

describe('redundant cases merged into a parametrised block stay countable', () => {
  it('merging redundant cases into it.each keeps the parametrised block countable, so coverage loss is visible', () => {
    const many = "it('a',()=>{});\nit('b',()=>{});\nit('c',()=>{});\n";
    const each = "it.each([1,2,3])('v %s',()=>{});\n";
    expect(countCases(many).declared).toBe(3);
    expect(countCases(each)).toEqual({ declared: 1, eachBlocks: 1 });
  });
});
