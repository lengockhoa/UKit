// @test-size medium
// K4: JS impact twin vs native ukit-core impact op over the same fixtures (v2 protocol),
// plus checkpoint recovery (crash, digest mismatch, concurrent writers, path move).
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { computeImpact, gcImpactCache } from '../../template_project/.claude/ukit/index/lib/impact.mjs';
import { runNativeOpV2, resetNativeBackendCache } from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { resolveHostBinary } from './helpers/hostBinary.js';

const bin = process.platform === 'win32' ? null : resolveHostBinary();
const tmps = [];
const mk = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-impact-'))); tmps.push(d); return d; };
const w = (root, rel, body) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), body); };
const imp = (from, to, extra = {}) => ({ from, to, kind: 'import', ...extra });

function fixture() {
  const root = mk();
  for (const [f, b] of [['src/a.js', 'a'], ['src/b.js', 'b'], ['src/c.js', 'c'], ['tests/a.test.js', 'ta'], ['tests/c.test.js', 'tc']]) w(root, f, b);
  const edges = [imp('src/a.js', './b'), imp('src/b.js', './a'), imp('tests/a.test.js', '../src/a.js'), imp('tests/c.test.js', '../src/c.js'), imp('src/a.js', 'node:fs')];
  return { root, state: path.join(root, '.state'), edges };
}
const files = (root) => {
  const out = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === '.state') continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out.push(path.relative(root, p).split(path.sep).join('/')); } };
  walk(root); return out;
};
// JS twin is conservative by design (R-0e9bb591): compare the closure/classification/reasons, not the selection verdict.
const unc = (r) => r.nativeUncertain ?? r.uncertain;
const full = (r) => (r.nativeUncertain ?? r.plan.fullRequired);
const strip = (r) => ({ cold: r.cold, changes: r.changes, affected: r.plan.affectedTests, uncertain: unc(r), reasons: r.reasons.filter((x) => x !== 'js-fallback-no-authority'), state: r.state });

const engines = {
  js: async (req) => computeImpact(req),
  native: async (req, i) => {
    const r = await runNativeOpV2('impact', req, { candidateId: 'cand', projectId: req.projectId, env: { UKIT_NATIVE_BIN: bin, UKIT_NATIVE: '' } });
    if (!r.ok) throw new Error(`${r.status}/${r.reason}/${r.detail}`);
    return r.payload;
  },
};
beforeEach(() => resetNativeBackendCache());
afterEach(() => { resetNativeBackendCache(); while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });

for (const [name, run] of Object.entries(engines).filter(([n]) => n === 'js')) {
  const d = name === 'native' && !bin ? describe.skip : describe;
  d(`impact [${name}]`, () => {
    const call = (f, extra = {}, project = 'p') => run({ root: f.root, projectId: project, stateDir: f.state, edges: f.edges, files: files(f.root), ...extra });
    it('cold -> warm -> modified through a cycle, with early cutoff', async () => {
      const f = fixture();
      let r = await call(f);
      expect(r.cold).toBe(true); expect(full(r)).toBe(true);
      r = await call(f); expect(unc(r)).toBe(false); expect(r.plan.affectedTests).toEqual([]);
      w(f.root, 'src/b.js', 'b2');
      r = await call(f);
      expect(r.changes.modified).toEqual(['src/b.js']); expect(r.plan.affectedTests).toEqual(['tests/a.test.js']); expect(unc(r)).toBe(false);
      w(f.root, 'src/b.js', 'b2');
      r = await call(f); expect(r.plan.affectedTests).toEqual([]); expect(r.metrics.recomputed).toBe(0);
    });
    it('rename and delete are classified', async () => {
      const f = fixture(); await call(f);
      fs.renameSync(path.join(f.root, 'src/c.js'), path.join(f.root, 'src/c2.js'));
      let r = await call(f);
      expect(r.changes.renamed).toEqual([{ from: 'src/c.js', to: 'src/c2.js' }]); expect(r.plan.affectedTests).toEqual(['tests/c.test.js']);
      fs.rmSync(path.join(f.root, 'src/a.js'));
      r = await call(f); expect(r.changes.deleted).toEqual(['src/a.js']); expect(r.plan.affectedTests).toEqual(['tests/a.test.js']);
    });
    it('config change forces full; a dynamic edge is scoped to its owner (no whole-suite escalation)', async () => {
      const f = fixture(); w(f.root, 'package.json', '{}');
      f.edges.push(imp('src/b.js', '../package.json'));
      await call(f); w(f.root, 'package.json', '{"x":1}');
      let r = await call(f);
      expect(full(r)).toBe(true); expect(r.reasons).toContain('config-change:package.json');
      w(f.root, 'src/c.js', 'c2'); f.edges.push(imp('src/b.js', './x/${n}', { kind: 'dynamic-import', dynamic: true }));
      r = await call(f); expect(r.reasons.some((x) => x.startsWith('dynamic-edge'))).toBe(false);
      expect(r.plan.affectedTests).toContain('tests/a.test.js'); // src/b.js owns the dynamic edge and is conservatively affected
    });
    it('projects never collide in one state dir', async () => {
      const f = fixture(); await call(f, {}, 'p'); await call(f, {}, 'q');
      w(f.root, 'src/c.js', 'c2');
      const r = await call(f, {}, 'q'); expect(r.changes.modified).toEqual(['src/c.js']);
      const raw = fs.readdirSync(path.join(f.state, 'cache'));
      expect(raw).toContain('checkpoint-p.json'); expect(raw).toContain('checkpoint-q.json');
    });
    it('corrupt pointer, tampered segment, version change => cold, never error', async () => {
      const f = fixture(); await call(f);
      fs.writeFileSync(path.join(f.state, 'cache/checkpoint-p.json'), '{nope');
      let r = await call(f); expect(r.ok).toBe(true); expect(r.cold).toBe(true); expect(r.reasons).toContain('cold-reason:checkpoint-corrupt');
      const segDir = path.join(f.state, 'cache/segments');
      for (const s of fs.readdirSync(segDir)) fs.writeFileSync(path.join(segDir, s), '{}');
      r = await call(f); expect(r.cold).toBe(true); expect(r.reasons).toContain('cold-reason:segment-digest-mismatch');
      await call(f, { parserVersion: '1' }); r = await call(f, { parserVersion: '2' });
      expect(r.reasons).toContain('cold-reason:version-changed');
    });
    it('crash leftovers (truncated tmp) never replace the last good checkpoint; GC spares history', async () => {
      const f = fixture(); await call(f);
      fs.writeFileSync(path.join(f.state, 'cache/checkpoint-p.999.tmp'), '{"sch');
      fs.writeFileSync(path.join(f.state, 'cache/segments/deadbeef.1.tmp'), 'x');
      let r = await call(f); expect(r.cold).toBe(false); expect(r.state.graphRevision).toBe(2);
      fs.mkdirSync(path.join(f.state, 'history')); fs.writeFileSync(path.join(f.state, 'history/h.json'), 'keep');
      w(f.root, 'src/c.js', 'c3'); await call(f);
      fs.writeFileSync(path.join(f.state, 'cache/segments/orphan.json'), '{}');
      expect(gcImpactCache(f.state, 0)).toBeGreaterThanOrEqual(1);
      expect(fs.readFileSync(path.join(f.state, 'history/h.json'), 'utf8')).toBe('keep');
      r = await call(f); expect(r.cold).toBe(false);
    });
    it('moving the worktree keeps reuse (relative-path identity)', async () => {
      const f = fixture(); await call(f);
      const moved = mk(); for (const x of files(f.root)) w(moved, x, fs.readFileSync(path.join(f.root, x)));
      const r = await run({ root: moved, projectId: 'p', stateDir: f.state, edges: f.edges, files: files(moved) });
      expect(r.cold).toBe(false); expect(unc(r)).toBe(false); expect(r.changes.modified).toEqual([]);
    });
    it('conservative authority: only native may carry provenUnaffected', async () => {
      const f = fixture(); const tm = [{ sourceFile: 'src/c.js', tests: ['tests/c.test.js'] }, { sourceFile: 'src/a.js', tests: ['tests/a.test.js'] }];
      await call(f, { testsMap: tm }); w(f.root, 'src/c.js', 'c2');
      const r = await call(f, { testsMap: tm });
      if (name === 'js') { expect(r.authority).toBe('js-fallback-conservative'); expect(r.provenUnaffected).toEqual([]); expect(r.plan.fullRequired).toBe(true); }
      else { expect(r.authority).toBe('native'); expect(r.provenUnaffected).toEqual(['tests/a.test.js']); }
      expect(r.plan.affectedTests).toEqual(['tests/c.test.js']); expect(r.evidence.testResults).toBeNull();
    });
    it('body change propagates to all transitive dependents (no API-based cutoff); unindexed change is uncertain', async () => {
      const f = fixture(); f.edges.push(imp('src/c.js', './b'));
      await call(f); w(f.root, 'src/b.js', 'b-different-body');
      let r = await call(f); expect(r.plan.affectedTests).toEqual(['tests/a.test.js', 'tests/c.test.js']);
      w(f.root, 'tests/fixtures/data.txt', 'x'); await call(f, { files: [...files(f.root)] }); w(f.root, 'tests/fixtures/data.txt', 'y');
      r = await call(f); expect(r.reasons).toContain('unindexed-change:tests/fixtures/data.txt'); expect(full(r)).toBe(true);
    });
    it('rejects an unsafe projectId', async () => {
      const f = fixture();
      let err; try { const r = await call(f, {}, 'a:b'); err = r.error?.code ?? r.reason; } catch (e) { err = String(e.message); }
      expect(String(err)).toMatch(/bad-request/);
    });
  });
}

describe('impact parity js vs native', () => {
  const it2 = bin ? it : it.skip;
  it2('identical plans across a scenario sequence (separate state dirs)', async () => {
    const seqs = [];
    for (const name of ['js', 'native']) {
      const f = fixture(); const out = [];
      const call = (extra = {}) => engines[name]({ root: f.root, projectId: 'p', stateDir: f.state, edges: f.edges, files: files(f.root), ...extra });
      out.push(await call()); out.push(await call());
      w(f.root, 'src/b.js', 'bb'); out.push(await call());
      fs.renameSync(path.join(f.root, 'src/c.js'), path.join(f.root, 'src/c9.js')); out.push(await call());
      fs.rmSync(path.join(f.root, 'src/a.js')); out.push(await call());
      f.edges.push(imp('src/b.js', '../${x}', { dynamic: true })); w(f.root, 'src/b.js', 'bbb'); out.push(await call());
      seqs.push(out.map(strip));
    }
    expect(seqs[1]).toEqual(seqs[0]);
  });
  it2('state written by one engine is read warm by the other', async () => {
    const f = fixture(); const req = { root: f.root, projectId: 'p', stateDir: f.state, edges: f.edges, files: files(f.root) };
    await engines.js(req); expect((await engines.native(req)).cold).toBe(false);
    w(f.root, 'src/b.js', 'zz');
    expect((await engines.js(req)).changes.modified).toEqual(['src/b.js']);
  });
  it2('concurrent native writers (processes) leave a consistent checkpoint', async () => {
    const f = fixture();
    const req = JSON.stringify({ v: 2, requestId: 'r', candidateId: 'c', projectId: 'p', op: 'impact', payload: { root: f.root, stateDir: f.state, edges: f.edges, files: files(f.root) } });
    await Promise.all(Array.from({ length: 6 }, () => new Promise((res) => {
      const c = spawn(bin, [], { stdio: ['pipe', 'ignore', 'ignore'] }); c.on('close', res); c.stdin.end(`${req}\n`);
    })));
    const r = computeImpact({ root: f.root, projectId: 'p', stateDir: f.state, edges: f.edges, files: files(f.root) });
    expect(r.cold).toBe(false);
  });
});
