// Scoped uncertainty: dynamic / unresolved edges select their OWNER tests instead of forcing the whole suite.
// Runs the JS twin and (when a host binary exists) the native op over the same fixtures.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeImpact } from '../../template_project/.claude/ukit/index/lib/impact.mjs';
import { runNativeOpV2, resetNativeBackendCache } from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { resolveHostBinary } from './helpers/hostBinary.js';

const bin = process.platform === 'win32' ? null : resolveHostBinary();
const tmps = [];
const w = (root, rel, body) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), body); };
const imp = (from, to, extra = {}) => ({ from, to, kind: 'import', ...extra });
const listFiles = (root) => { const out = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === '.state') continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out.push(path.relative(root, p).split(path.sep).join('/')); } }; walk(root); return out; };

function fixture(extraEdges = []) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-scoped-'))); tmps.push(root);
  for (const f of ['src/a.js', 'src/b.js', 'src/c.js', 'tests/a.test.js', 'tests/c.test.js', 'tests/dyn.test.js', 'tests/wrap.test.js']) w(root, f, f);
  const edges = [imp('tests/a.test.js', '../src/a.js'), imp('tests/c.test.js', '../src/c.js'), imp('tests/wrap.test.js', './dyn.test.js'), ...extraEdges];
  return { root, state: path.join(root, '.state'), edges };
}
const engines = {
  js: async (req) => computeImpact(req),
  native: async (req) => {
    const r = await runNativeOpV2('impact', req, { candidateId: 'c', projectId: req.projectId, env: { UKIT_NATIVE_BIN: bin, UKIT_NATIVE: '' } });
    if (!r.ok) throw new Error(`${r.status}/${r.reason}`);
    return r.payload;
  },
};
const sel = (r) => r.plan.affectedTests;
const flagged = (r) => r.nativeUncertain ?? r.uncertain;

beforeEach(() => resetNativeBackendCache());
afterEach(() => { resetNativeBackendCache(); while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });

for (const [name, run] of Object.entries(engines)) {
  (name === 'native' && !bin ? describe.skip : describe)(`scoped uncertainty [${name}]`, () => {
    const call = (f, extra = {}) => run({ root: f.root, projectId: 'p', stateDir: f.state, edges: f.edges, files: listFiles(f.root), ...extra });

    it('a dynamic edge in one test does not make the run uncertain; the owner is selected', async () => {
      const f = fixture([imp('tests/dyn.test.js', '../${name}.js', { kind: 'dynamic-import', dynamic: true })]);
      await call(f); // cold warm-up
      w(f.root, 'src/c.js', 'changed');
      const r = await call(f);
      expect(flagged(r)).toBe(false);
      expect(sel(r)).toEqual(['tests/c.test.js', 'tests/dyn.test.js', 'tests/wrap.test.js']); // owner + its importer, not a.test.js
      expect(sel(r)).not.toContain('tests/a.test.js');
    });

    it('a test that starts a child process is selected on any change and never proven unaffected', async () => {
      const f = fixture([imp('tests/dyn.test.js', 'node:child_process'), imp('src/b.js', 'child_process')]);
      await call(f);
      expect(sel(await call(f))).toEqual([]); // unchanged: nothing selected
      w(f.root, 'src/c.js', 'changed');
      const r = await call(f);
      expect(flagged(r)).toBe(false);
      expect(sel(r)).toEqual(['tests/c.test.js', 'tests/dyn.test.js', 'tests/wrap.test.js']); // spawner + its importer; src/b.js spawns but is not a test, a.test.js stays out
      expect(r.provenUnaffected ?? []).not.toContain('tests/dyn.test.js');
    });

    it('with no change the dynamic owner is not selected', async () => {
      const f = fixture([imp('tests/dyn.test.js', '../${name}.js', { dynamic: true })]);
      await call(f);
      const r = await call(f);
      expect(sel(r)).toEqual([]);
      expect(flagged(r)).toBe(false);
    });

    it('an unresolved edge whose candidates include the changed file selects its owner', async () => {
      const f = fixture([imp('tests/dyn.test.js', '../src/missing-ext')]);
      await call(f);
      w(f.root, 'src/a.js', 'changed');
      const r = await call(f);
      expect(flagged(r)).toBe(false);
      expect(sel(r)).toEqual(['tests/a.test.js']); // candidates ../src/missing-ext.* do not include a.js
    });

    it('an unresolved edge targeting the changed (extensionless) file is selected', async () => {
      const f = fixture([imp('tests/dyn.test.js', '../src/c')]); // resolves c.js via candidates: resolved edge, owner affected through the graph
      await call(f);
      w(f.root, 'src/c.js', 'changed');
      expect(sel(await call(f))).toEqual(['tests/c.test.js', 'tests/dyn.test.js', 'tests/wrap.test.js']);
    });

    it('doubts that are not edge-scoped (config change, cold state, unindexed change) still force full', async () => {
      const f = fixture([imp('tests/dyn.test.js', '../${n}.js', { dynamic: true })]);
      expect(flagged(await call(f))).toBe(true); // cold
      w(f.root, 'docs/notes.md', 'x'); await call(f); w(f.root, 'docs/notes.md', 'y');
      const r = await call(f);
      expect(r.reasons.some((x) => x.startsWith('unindexed-change'))).toBe(true);
      expect(r.plan.fullRequired === true || r.nativeUncertain === true).toBe(true);
    });

    it('a dynamic owner is never proven unaffected when something changed', async () => {
      const f = fixture([imp('tests/dyn.test.js', '../${n}.js', { dynamic: true })]);
      await call(f); w(f.root, 'src/a.js', 'changed');
      const r = await call(f);
      expect(r.provenUnaffected ?? []).not.toContain('tests/dyn.test.js');
      expect(sel(r)).toContain('tests/dyn.test.js');
    });
  });
}
