// What a verification leaves on disk and what a later, unrelated process makes of it: the shipped CLI, real vitest and the native impact op.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { evaluateGate, pruneEvidence } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { goodResults, writeShadow } from '../../helpers/uveGateLedger.mjs';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';
import { REPO, sh } from '../b27/_uve-fixture.js';
import { project, texts } from './l1-kit.js';

const A = 'tests/a.test.js'; const B = 'tests/b.test.js'; const C = 'tests/c.test.js';
const test = (dep, extra = '') => `import { it, expect } from 'vitest';\nimport { ${dep} } from '../src/${dep}.js';\n${extra}it('adds up', () => expect(${dep}).toBe(1));\n`;
const src = (dep, note = '') => `export const ${dep} = 1;${note && ` // ${note}`}\n`;
const INDEX = path.join(REPO, 'template_project', '.claude', 'ukit', 'index');
const open = []; afterEach(() => { for (const p of open.splice(0)) p.cleanup(); });
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
/** The copy of the engine names the program it came with, as an installed one does. */
const delivered = (copy) => { const bin = resolveHostBinary(); if (bin) { fs.mkdirSync(path.join(copy, 'native'), { recursive: true }); fs.writeFileSync(path.join(copy, 'native', 'manifest.json'), JSON.stringify({ sha256: sha(fs.readFileSync(bin)) })); } };

/** A project with an open reuse gate and an uncommitted edit in both tested sources. */
async function gated(files = {}, share = null) {
  const p = await project({ 'src/v.js': src('v'), 'src/w.js': src('w'), 'src/u.js': src('u'), [A]: test('v'), [B]: test('w'), [C]: test('u'), ...files }, { index: false }); open.push(p);
  Object.assign(p.env, share ?? {}, { UKIT_NATIVE_BIN: resolveHostBinary() });
  writeShadow(p.root, goodResults());
  const had = [process.env.HOME, process.env.USERPROFILE]; Object.assign(process.env, { HOME: p.env.HOME, USERPROFILE: p.env.USERPROFILE });
  try { await evaluateGate(p.root, { nativeProbe: async () => true }); } finally { for (const [i, k] of ['HOME', 'USERPROFILE'].entries()) if (had[i] === undefined) delete process.env[k]; else process.env[k] = had[i]; }
  p.git('add', '-A'); p.git('commit', '-qm', 'gate');
  p.write('src/v.js', src('v', 'edited')); p.write('src/w.js', src('w', 'edited')); await p.refresh();
  p.uve = path.join(p.root, '.ukit', 'storage', 'uve');
  p.at = async (root, args, cli = path.join(INDEX, 'test-batches.mjs')) => JSON.parse((await sh([cli, ...args, '--json', '--root', root], root, p.env)).stdout);
  p.run = async () => { const r = (await p.json(['run', '--changed'])).body; expect(r.verdict, JSON.stringify(r).slice(0, 2000)).toBe('PASS'); return r; };
  p.plan = async () => (await p.json(['plan', '--changed'])).body;
  p.pointer = () => { const d = path.join(p.uve, 'impact', 'cache'); const [n] = fs.readdirSync(d).filter((f) => /^checkpoint-.*\.json$/.test(f)); return { file: path.join(d, n), ...JSON.parse(fs.readFileSync(path.join(d, n), 'utf8')) }; };
  return p;
}
const status = (body) => Object.fromEntries([A, B, C].map((f) => [f, body.plan.files[f]?.status]));
const REUSED = { [A]: 'cached', [B]: 'cached' };

describe('durable verification state', () => {
  it('UVE:651 UVE:652 UVE:656 a new process rebuilds its view from the project alone; asking a question records nothing', async () => {
    const p = await gated();
    const before = await p.plan();
    expect(before.plan.native.reasons).toContain('cold-state');
    expect([p.evidence(), fs.existsSync(path.join(p.uve, 'impact')), fs.existsSync(path.join(p.uve, 'env.json'))]).toEqual([[], false, false]); // a query result lives and dies with its process
    const cold = await p.run(); expect(cold.uveImpactCheckpoint).toEqual({ committed: true, reason: 'committed' });
    const kept = Object.fromEntries(texts(p.uve));
    const warm = await p.plan();
    expect([warm.plan.native.uncertain, warm.plan.native.reasons, warm.selection.execute]).toEqual([false, [], 0]);
    expect(status(warm)).toMatchObject(REUSED);
    expect(Object.fromEntries(texts(p.uve))).toEqual(kept); // reading it changes nothing
    fs.rmSync(path.join(p.uve, 'impact'), { recursive: true }); // and it comes from there, not from a process that stayed alive
    expect((await p.plan()).plan.native.reasons).toContain('cold-state');
  }, 120_000);

  it('UVE:653 UVE:654 UVE:655 UVE:658 UVE:674 every stored object is plain versioned data with its own digest, producer and separate versions', async () => {
    const p = await gated(); await p.run();
    const { file, ...ptr } = p.pointer(); const meta = JSON.parse(fs.readFileSync(path.join(p.root, '.cache/index/meta.json'), 'utf8'));
    expect(Object.keys(ptr).sort()).toEqual(['graphRevision', 'parserVersion', 'policyVersion', 'producer', 'producerVersion', 'projectId', 'schema', 'segment', 'segmentHistory', 'segmentSha256', 'snapshotId']);
    expect(ptr).toMatchObject({ schema: 2, graphRevision: 1, snapshotId: meta.generatedAt, parserVersion: `index-${meta.schemaVersion}`, policyVersion: sha(fs.readFileSync(path.join(INDEX, 'uve.mjs'))).slice(0, 16), producer: 'ukit-core-impact' });
    expect(ptr.producerVersion).toMatch(/^\d+\.\d+\.\d+$/);
    const bytes = fs.readFileSync(path.join(path.dirname(file), ptr.segment)); const seg = JSON.parse(bytes);
    expect(sha(bytes)).toBe(ptr.segmentSha256);
    expect([seg.schema, seg.producer, seg.producerVersion]).toEqual([2, ptr.producer, ptr.producerVersion]);
    // The contents are project paths and content digests: no engine-internal handle, offset or layout.
    const own = Object.entries(seg.entries).filter(([k]) => /:(src|tests)\//.test(k));
    expect(own.length).toBe(6);
    for (const [k, h] of own) { expect(k.startsWith(`${ptr.projectId}:`)).toBe(true); expect(h).toBe(sha(fs.readFileSync(path.join(p.root, k.slice(ptr.projectId.length + 1))))); }
    expect(Object.keys(seg.entries)).toEqual(Object.keys(seg.entries).sort()); // stable order: equal state, equal bytes
    for (const [name, digest] of Object.entries(meta.artifactDigests)) expect([name, sha(fs.readFileSync(path.join(p.root, '.cache/index', name)))]).toEqual([name, digest]);
    expect(Object.keys(meta.artifactDigests).sort()).toEqual(fs.readdirSync(path.join(p.root, '.cache/index')).filter((n) => n.endsWith('.json') && !['meta.json', 'edit-graph.json'].includes(n)).sort());
    for (const { rec, name } of p.evidence()) expect([rec.schema, `${rec.key}.json`, /^hmac1:[0-9a-f]{64}$/.test(rec.integrity)]).toEqual([1, name, true]);
  }, 120_000);

  it('UVE:657 UVE:675 UVE:676 an upgrade that keeps the rules recomputes only what changed; one that changes them starts over', async () => {
    const p = await gated(); await p.run();
    const copy = path.join(p.home, 'ukit'); fs.cpSync(path.dirname(INDEX), copy, { recursive: true }); delivered(copy);
    const cli = path.join(copy, 'index', 'test-batches.mjs'); const plan = () => p.at(p.root, ['plan', '--changed'], cli);
    const touch = async (f, fn) => { const at = path.join(copy, 'index', f); const text = fs.readFileSync(at, 'utf8'); fs.writeFileSync(at, `${text}\n// next version\n`); try { return await fn(); } finally { fs.writeFileSync(at, text); } };
    p.write('src/v.js', src('v', 'edited again')); await p.refresh('src/v.js');
    const kept = await touch('route-catalog.mjs', plan);
    expect([kept.plan.native.reasons, status(kept)]).toEqual([[], { [A]: 'required', [B]: 'cached', [C]: 'unaffected' }]);
    const parsed = async () => { const r = await sh([path.join(copy, 'index', 'refresh-index.mjs'), '--root', p.root], p.root, p.env); return Number(/^parsed: (\d+)$/m.exec(r.stdout)?.[1]); };
    p.write('src/w.js', src('w', 'edited again'));
    const small = await touch('route-catalog.mjs', parsed); expect(small).toBe(1);
    const other = await touch('uve.mjs', plan);
    expect(other.plan.native.reasons).toEqual(expect.arrayContaining(['cold-state', 'cold-reason:version-changed']));
    expect(status(other)).toEqual({ [A]: 'required', [B]: 'required', [C]: 'required' });
    // The parser's format is part of the same check.
    const metaFile = path.join(p.root, '.cache/index/meta.json'); const { file, ...ptr } = p.pointer(); expect(fs.existsSync(metaFile)).toBe(true);
    fs.writeFileSync(file, JSON.stringify({ ...ptr, parserVersion: 'index-13' }));
    expect((await p.plan()).plan.native.reasons).toContain('cold-reason:version-changed');
    const again = await p.run(); expect(again.uveImpactCheckpoint.committed).toBe(true);
    expect((await p.plan()).plan.native.reasons).toEqual([]); // the comprehensive run replaced the state it could not use
  }, 180_000);

  it('UVE:670 UVE:671 UVE:672 a moved project keeps its passes, a copy or a second project never borrows them', async () => {
    const p = await gated(); await p.run(); const id = p.pointer().projectId;
    const moved = `${p.root}-moved`; const cloned = `${p.root}-copy`;
    fs.cpSync(p.root, cloned, { recursive: true, verbatimSymlinks: true }); await sh([path.join(INDEX, 'refresh-index.mjs'), '--root', cloned], cloned, p.env);
    try {
      const copy = await p.at(cloned, ['plan', '--changed']);
      expect(copy.plan.native.reasons).toContain('cold-state'); expect(status(copy)).toMatchObject({ [A]: 'required', [B]: 'required' });
      const { key } = p.evidence()[0].rec;
      const read = async (root) => JSON.parse((await sh(['--input-type=module', '-e', `import { readEvidence } from ${JSON.stringify(pathToFileURL(path.join(INDEX, 'uve.mjs')).href)}; const { ok, reason } = readEvidence(${JSON.stringify(root)}, ${JSON.stringify(key)}); console.log(JSON.stringify([ok, reason]));`], root, p.env)).stdout);
      expect([(await read(p.root))[0], await read(cloned)]).toEqual([true, [false, 'other-project']]); // the copied record itself is refused
      const ran = await p.at(cloned, ['run', '--changed']); expect(ran.verdict).toBe('PASS');
      expect(status(await p.at(cloned, ['plan', '--changed']))).toMatchObject(REUSED);
      expect(status(await p.plan())).toMatchObject(REUSED); // the original is untouched
      fs.renameSync(p.root, moved);
      const at = await p.at(moved, ['plan', '--changed']);
      expect([at.plan.native.reasons, status(at)]).toEqual([[], expect.objectContaining(REUSED)]);
      for (const [, text] of texts(path.join(moved, '.ukit/storage/uve/evidence'))) expect(text).not.toContain(p.root);
      // A recreated worktree: new files, new modification times, the saved state put back.
      const files = ['src', 'tests'].map((d) => path.join(moved, d)); for (const d of files) { fs.cpSync(d, `${d}.new`, { recursive: true }); fs.rmSync(d, { recursive: true }); fs.renameSync(`${d}.new`, d); }
      fs.renameSync(moved, p.root); await p.refresh();
      expect(status(await p.plan())).toMatchObject(REUSED);
      const { segment } = p.pointer(); p.write('src/v.js', src('v', 'moved on')); await p.refresh(); await p.run();
      // Equal state is one stored object: going back to it adds no second copy.
      const objects = () => fs.readdirSync(path.join(p.uve, 'impact/cache/segments')).sort(); const two = objects(); expect([two.length, p.pointer().segment === segment]).toEqual([2, false]);
      p.write('src/v.js', src('v', 'edited')); await p.refresh(); await p.run(); expect([objects(), p.pointer().segment]).toEqual([two, segment]);
      expect(JSON.parse(fs.readFileSync(path.join(p.uve, 'project.json'), 'utf8'))).toEqual({ schema: 1, id, path: p.root });
    } finally { for (const d of [moved, cloned]) fs.rmSync(d, { recursive: true, force: true }); }
  }, 240_000);

  it('UVE:673 switching branches and rebasing reuse a pass exactly where the content is the one that passed', async () => {
    const p = await gated(); await p.run();
    const git = (...a) => { const r = p.git(...a); expect(r.status, r.stderr).toBe(0); return r.stdout.trim(); };
    git('stash', '-q'); const main = git('rev-parse', '--abbrev-ref', 'HEAD'); git('stash', 'pop', '-q');
    git('checkout', '-qb', 'topic'); git('commit', '-qam', 'topic'); const topic = git('rev-parse', 'HEAD');
    const plan = async () => { await p.refresh(); return (await p.json(['plan', '--changed', '--since', main])).body; };
    expect(status(await plan())).toMatchObject(REUSED); // now committed, on another branch: the same content
    git('checkout', '-q', main); p.write('src/w.js', src('w', 'main')); p.write('src/x.js', src('x')); git('checkout', '-q', '--', 'src/w.js'); git('add', 'src/x.js'); // a file outside the import graph would rightly require every test
    git('commit', '-qm', 'main moves on');
    p.write('src/v.js', src('v', 'other')); await p.refresh();
    expect(status(await p.plan())[A]).toBe('required'); // same path, same title, other content
    git('checkout', '-q', '--', 'src/v.js'); git('checkout', '-q', 'topic'); git('rebase', '-q', main);
    expect(git('rev-parse', 'HEAD')).not.toBe(topic);
    expect(status(await plan())).toMatchObject(REUSED);
  }, 180_000);

  it('UVE:677 UVE:678 measurements outlive the caches, and trimming removes only records the store wrote', async () => {
    const p = await gated(); await p.run();
    const history = path.join(p.storage, 'history.json'); const saved = JSON.parse(fs.readFileSync(history, 'utf8'));
    expect(Object.keys(saved.files).sort()).toContain(A);
    fs.rmSync(p.uve, { recursive: true }); fs.rmSync(path.join(p.storage, 'runs'), { recursive: true });
    const r = await p.run(); expect(status(r)[A]).toBe('executed');
    expect(JSON.parse(fs.readFileSync(history, 'utf8')).files[A].msRuns.length).toBe(saved.files[A].msRuns.length + 1);
    const dir = path.join(p.uve, 'evidence'); const mine = [path.join(dir, 'my notes.json'), path.join(dir, 'decision.v1.json'), path.join(dir, 'notes.json'), path.join(dir, 'README.txt'), path.join(p.root, '.ukit/storage/memory.json')];
    for (const f of mine) { fs.writeFileSync(f, '{}'); fs.utimesSync(f, 1, 1); } // the oldest files there
    const count = p.evidence().filter((e) => e.rec.key).length; expect(count).toBeGreaterThanOrEqual(2);
    expect(pruneEvidence(p.root, 1)).toBe(count - 1);
    expect(mine.every((f) => fs.existsSync(f))).toBe(true);
    expect(fs.readdirSync(dir).filter((n) => /^[0-9a-f]{64}\.json$/.test(n)).length).toBe(1);
  }, 120_000);
});
