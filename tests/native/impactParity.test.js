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
const strip = (r) => { const { metrics, ...rest } = r; return rest; };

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

for (const [name, run] of Object.entries(engines)) {
  const d = name === 'native' && !bin ? describe.skip : describe;
  d(`impact [${name}]`, () => {
    const call = (f, extra = {}, project = 'p') => run({ root: f.root, projectId: project, stateDir: f.state, edges: f.edges, files: files(f.root), ...extra });
    it('cold -> warm -> modified through a cycle, with early cutoff', async () => {
      const f = fixture();
      let r = await call(f);
      expect(r.cold).toBe(true); expect(r.plan.fullRequired).toBe(true);
      r = await call(f); expect(r.uncertain).toBe(false); expect(r.plan.affectedTests).toEqual([]);
      w(f.root, 'src/b.js', 'b2');
      r = await call(f);
      expect(r.changes.modified).toEqual(['src/b.js']); expect(r.plan.affectedTests).toEqual(['tests/a.test.js']); expect(r.uncertain).toBe(false);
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
    it('dynamic edge and config change force full', async () => {
      const f = fixture(); w(f.root, 'package.json', '{}');
      f.edges.push(imp('src/b.js', '../package.json'));
      await call(f); w(f.root, 'package.json', '{"x":1}');
      let r = await call(f);
      expect(r.plan.fullRequired).toBe(true); expect(r.reasons).toContain('config-change:package.json');
      w(f.root, 'src/c.js', 'c2'); f.edges.push(imp('src/b.js', './x/${n}', { kind: 'dynamic-import', dynamic: true }));
      r = await call(f); expect(r.reasons.some((x) => x.startsWith('dynamic-edge'))).toBe(true);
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
      expect(gcImpactCache(f.state)).toBeGreaterThanOrEqual(1);
      expect(fs.readFileSync(path.join(f.state, 'history/h.json'), 'utf8')).toBe('keep');
      r = await call(f); expect(r.cold).toBe(false);
    });
    it('moving the worktree keeps reuse (relative-path identity)', async () => {
      const f = fixture(); await call(f);
      const moved = mk(); for (const x of files(f.root)) w(moved, x, fs.readFileSync(path.join(f.root, x)));
      const r = await run({ root: moved, projectId: 'p', stateDir: f.state, edges: f.edges, files: files(moved) });
      expect(r.cold).toBe(false); expect(r.uncertain).toBe(false); expect(r.changes.modified).toEqual([]);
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
