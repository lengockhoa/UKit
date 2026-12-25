// Processes that die (SIGKILL) at the worst moment, and what the next ordinary command makes of what they left.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { evaluateGate, migrateUveState } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { goodResults, writeShadow } from '../../helpers/uveGateLedger.mjs';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';
import { CLI, REFRESH, REPO } from '../b27/_uve-fixture.js';
import { project, until } from './l1-kit.js';

const A = 'tests/a.test.js'; const B = 'tests/b.test.js';
const INDEX = path.join(REPO, 'template_project', '.claude', 'ukit', 'index');
const test = (dep, extra = '') => `import { it, expect } from 'vitest';\nimport { ${dep} } from '../src/${dep}.js';\n${extra}it('adds up', () => expect(${dep}).toBe(1));\n`;
const src = (dep, note = '') => `export const ${dep} = 1;${note && ` // ${note}`}\n`;
const lib = (name) => JSON.stringify(pathToFileURL(path.join(INDEX, name)).href);
const open = []; afterEach(() => { for (const p of open.splice(0)) p.cleanup(); });
const old = (f) => fs.utimesSync(f, new Date(Date.now() - 7_200_000), new Date(Date.now() - 7_200_000));

async function gated(files = {}) {
  const p = await project({ 'src/v.js': src('v'), 'src/w.js': src('w'), [A]: test('v'), [B]: test('w'), ...files }, { index: false }); open.push(p);
  p.env.UKIT_NATIVE_BIN = resolveHostBinary();
  writeShadow(p.root, goodResults());
  const had = [process.env.HOME, process.env.USERPROFILE]; Object.assign(process.env, { HOME: p.env.HOME, USERPROFILE: p.env.USERPROFILE });
  try { await evaluateGate(p.root, { nativeProbe: async () => true }); } finally { for (const [i, k] of ['HOME', 'USERPROFILE'].entries()) if (had[i] === undefined) delete process.env[k]; else process.env[k] = had[i]; }
  p.git('add', '-A'); p.git('commit', '-qm', 'gate');
  p.write('src/v.js', src('v', 'edited')); p.write('src/w.js', src('w', 'edited')); await p.refresh();
  p.cache = path.join(p.root, '.ukit', 'storage', 'uve', 'impact', 'cache');
  p.run = async () => (await p.json(['run', '--changed'])).body;
  p.plan = async () => (await p.json(['plan', '--changed'])).body;
  p.pointerFile = () => path.join(p.cache, fs.readdirSync(p.cache).find((f) => /^checkpoint-.*\.json$/.test(f)));
  p.pointer = () => JSON.parse(fs.readFileSync(p.pointerFile(), 'utf8'));
  p.segments = () => fs.readdirSync(path.join(p.cache, 'segments')).filter((n) => n.endsWith('.json')).sort();
  /** Run a script in its own process with the project's environment: { code, signal, out }. */
  p.node = (args, env = {}) => new Promise((res) => { const c = spawn(process.execPath, args, { cwd: p.root, env: { ...process.env, ...p.env, ...env }, stdio: ['ignore', 'pipe', 'ignore'] }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.on('close', (code, signal) => res({ code, signal, out })); });
  return p;
}
const status = (body) => Object.fromEntries([A, B].map((f) => [f, body.plan.files[f]?.status]));

describe('recovery from processes that died', () => {
  it('UVE:659 UVE:660 UVE:661 a commit killed between its data and its pointer leaves the last checkpoint in force', async () => {
    const p = await gated(); expect((await p.run()).uveImpactCheckpoint).toEqual({ committed: true, reason: 'committed' });
    const before = fs.readFileSync(p.pointerFile(), 'utf8'); const [first] = p.segments();
    p.write('src/v.js', src('v', 'edited twice')); await p.refresh();
    // This live process owns the update lock, so the run's commit has its data on disk and waits to publish it.
    const lock = p.pointerFile().replace(/\.json$/, '.lock'); fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, host: (await import('node:os')).hostname(), at: Date.now() }));
    const c = spawn(process.execPath, [CLI, 'run', '--changed', '--json', '--root', p.root], { cwd: p.root, env: { ...process.env, ...p.env }, stdio: 'ignore', detached: true });
    const gone = new Promise((r) => c.on('close', r));
    await until(() => p.segments().length === 2, 90_000); process.kill(-c.pid, 'SIGKILL'); await gone;
    // The lock stays held until a helper that outlived the run has given up on it; the pointer never moves in that time.
    for (let i = 0; i < 120; i += 1) { expect(fs.readFileSync(p.pointerFile(), 'utf8')).toBe(before); await new Promise((r) => setTimeout(r, 25)); }
    expect(JSON.parse(before).segment).toBe(`segments/${first}`);
    fs.rmSync(lock);
    expect((await p.plan()).plan.native.reasons).not.toContain('checkpoint-corrupt'); // the last verified state still answers
    const next = await p.run(); expect(next.uveImpactCheckpoint).toEqual({ committed: true, reason: 'committed' });
    expect(p.pointer()).toMatchObject({ graphRevision: 2, segmentHistory: expect.arrayContaining([first.slice(0, -5)]) });
    expect(p.pointer().segment).not.toBe(`segments/${first}`);
  }, 240_000);

  it('UVE:660 a source that changes while its tests run does not become the verified state', async () => {
    const p = await gated({ [A]: test('v', "import fs from 'node:fs';\nif (fs.existsSync('.ukit/edit')) fs.appendFileSync('src/w.js', '// meanwhile\\n');\n") });
    await p.run(); const before = fs.readFileSync(p.pointerFile(), 'utf8');
    p.write('src/v.js', src('v', 'edited twice')); await p.refresh(); p.write('.ukit/edit', '');
    const r = await p.run(); expect(r.uveImpactCheckpoint?.committed ?? false).toBe(false);
    expect(fs.readFileSync(p.pointerFile(), 'utf8')).toBe(before);
    fs.rmSync(path.join(p.root, '.ukit/edit')); await p.refresh();
    expect((await p.run()).uveImpactCheckpoint?.committed).toBe(true); expect(p.pointer().graphRevision).toBe(2);
  }, 240_000);

  it('UVE:662 an index build killed before any of its files is published is noticed and rebuilt to the same graph', async () => {
    const p = await gated();
    const kill = path.join(p.home, 'kill.mjs');
    fs.writeFileSync(kill, "import fs from 'node:fs/promises';\nconst r = fs.rename;\nfs.rename = async (a, b) => { if (String(b).endsWith('/' + process.env.KILL_AT)) process.kill(process.pid, 'SIGKILL'); return r(a, b); };\n");
    const dir = path.join(p.root, '.cache', 'index'); const read = (n) => JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'));
    const sorted = (xs) => xs.map((x) => JSON.stringify(x)).sort();
    const graph = () => [read('imports.json').items, read('tests-map.json').items, read('files.json').items.map((f) => f.filePath), read('symbols.json').items].map(sorted);
    const forms = [`${src('v')}`, `import { w } from './w.js';\nexport const v = w;\n`]; const seen = [];
    for (const [i, at] of ['files.json', 'symbols.json', 'imports.json', 'tests-map.json', 'meta.json'].entries()) {
      p.write('src/v.js', forms[(i + 1) % 2]);
      p.write(`src/n${i}.js`, `${src(`n${i}`)}export function f${i}() { return String(${i}); }\n`); p.write(`tests/n${i}.test.js`, test(`n${i}`)); // every file of the index has something new to say (one that says the same is not written again)
      const dead = await p.node(['--import', pathToFileURL(kill).href, REFRESH, '--root', p.root], { KILL_AT: at });
      expect([at, dead.signal]).toEqual([at, 'SIGKILL']);
      const plan = (await p.plan()).plan;
      // Half an update never answers as if it were whole: both tests are required, or the plan already has the new edge.
      expect([at, Object.keys(plan.files).includes(A)]).toEqual([at, true]);
      seen.push(JSON.stringify([plan.forcedAll, plan.index]));
      await p.refresh(); const recovered = graph();
      fs.rmSync(dir, { recursive: true }); await p.refresh();
      expect([at, recovered]).toEqual([at, graph()]);
    }
    expect(seen.filter((x) => /is not from the build meta\.json describes/.test(x)).length, seen.join('\n')).toBeGreaterThanOrEqual(1); // the reader itself notices a mix, before any rebuild
    expect(fs.readdirSync(dir).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  }, 240_000);

  it('UVE:662 UVE:657 the index of a version without digests is reused when it is one build and rebuilt when it is two', async () => {
    const p = await gated(); const meta = path.join(p.root, '.cache/index/meta.json');
    const older = () => { const { artifactDigests, ...rest } = JSON.parse(fs.readFileSync(meta, 'utf8')); expect(Object.keys(artifactDigests).length).toBeGreaterThan(5); fs.writeFileSync(meta, JSON.stringify(rest)); };
    const refresh = async () => { const { out } = await p.node([REFRESH, '--root', p.root, '--changed', 'src/v.js']); return ['mode', 'parsed', 'incrementalFallbackReason'].map((k) => new RegExp(`^${k}: (.*)$`, 'm').exec(out)?.[1] ?? null); };
    older(); p.write('src/v.js', src('v', 'edited twice'));
    expect(await refresh()).toEqual(['incremental', '1', null]);
    older(); p.write('src/v.js', src('v', 'edited three times'));
    const symbols = path.join(p.root, '.cache/index/symbols.json'); const s = JSON.parse(fs.readFileSync(symbols, 'utf8'));
    fs.writeFileSync(symbols, JSON.stringify({ ...s, generatedAt: new Date(Date.now() + 1000).toISOString() })); // published by a build that never got to meta.json
    expect(await refresh()).toEqual(['full', '5', 'previous-artifacts-not-from-one-build']);
  }, 120_000);

  it('UVE:663 UVE:664 UVE:666 a killed coordinator leaves no invented result, no slot and no lock that holds up the next run', async () => {
    const p = await gated({ [B]: test('w', "import fs from 'node:fs';\nif (fs.existsSync('.ukit/slow')) { fs.writeFileSync('.ukit/started', ''); for (let i = 0; i < 400 && fs.existsSync('.ukit/slow'); i += 1) await new Promise((r) => setTimeout(r, 50)); }\n") });
    p.config({ limits: { unit: 1 } }); p.write('.ukit/slow', '');
    const run = p.start(['run', '--changed']); await until(() => fs.existsSync(path.join(p.root, '.ukit/started')), 90_000);
    run.child.kill('SIGKILL'); await run.done; fs.rmSync(path.join(p.root, '.ukit/slow'));
    expect(p.evidence().filter((e) => e.rec.file === B)).toEqual([]); // B had started, never finished
    expect(fs.existsSync(p.cache)).toBe(false); // and no state was marked verified
    const slots = path.join(p.home, '.ukit', 'uve', 'slots'); const left = fs.readdirSync(slots).filter((n) => /\.(lease|ticket|res|slot)$|^(slot|ticket|res)-/.test(n));
    expect(left.length).toBeGreaterThan(0);
    fs.mkdirSync(p.cache, { recursive: true });
    const t = Date.now(); const next = await p.run(); expect(next.verdict, JSON.stringify(next).slice(0, 1500)).toBe('PASS');
    expect(status(next)[B]).toBe('executed'); expect(Date.now() - t).toBeLessThan(60_000);
    expect(next.uveImpactCheckpoint).toEqual({ committed: true, reason: 'committed' });
    expect(fs.readdirSync(slots).filter((n) => left.includes(n))).toEqual([]);
    // A checkpoint lock of a process that no longer exists is taken over as well.
    const lock = p.pointerFile().replace(/\.json$/, '.lock'); const dead = await p.node(['-e', 'console.log(process.pid)']);
    fs.writeFileSync(lock, JSON.stringify({ pid: Number(dead.out), host: (await import('node:os')).hostname(), token: 'gone', at: Date.now() }));
    p.write('src/v.js', src('v', 'edited twice')); await p.refresh();
    expect((await p.run()).uveImpactCheckpoint).toEqual({ committed: true, reason: 'committed' }); expect(fs.existsSync(lock)).toBe(false);
  }, 300_000);

  it('UVE:665 a cleanup killed half way loses nothing that is in use, and the next run finishes it', async () => {
    const p = await gated(); await p.run(); const live = p.segments();
    const dir = path.join(p.cache, 'segments'); const orphans = ['a', 'b', 'c', 'd'].map((c) => `${c.repeat(64)}.json`);
    for (const n of orphans) { fs.writeFileSync(path.join(dir, n), '{}'); old(path.join(dir, n)); }
    old(path.join(dir, live[0]));
    const script = `const { gcImpactCache } = await import(${lib('lib/impact.mjs')}); let n = 0; gcImpactCache(${JSON.stringify(path.dirname(p.cache))}, 60000, { beforeRemove: () => { if (++n === 3) process.kill(process.pid, 'SIGKILL'); } });`;
    expect((await p.node(['--input-type=module', '-e', script])).signal).toBe('SIGKILL');
    const half = p.segments(); expect(half).toContain(live[0]); expect(half.length).toBe(3); // two of four removed
    expect(status(await p.plan())).toEqual({ [A]: 'cached', [B]: 'cached' });
    p.write('src/v.js', src('v', 'edited twice')); await p.refresh(); await p.run();
    expect(p.segments().filter((n) => orphans.includes(n))).toEqual([]); expect(p.segments()).toContain(live[0]);
  }, 240_000);

  it('UVE:668 many processes migrating one store: one does it, and a newer format is never taken back', async () => {
    const p = await gated(); const file = path.join(p.root, '.ukit/storage/uve/env.json'); fs.mkdirSync(path.dirname(file), { recursive: true });
    const go = path.join(p.home, 'go');
    const script = `const fs = await import('node:fs'); const { migrateUveState } = await import(${lib('uve.mjs')}); console.log('ready'); while (!fs.existsSync(${JSON.stringify(go)})); console.log(JSON.stringify(migrateUveState(${JSON.stringify(p.root)})));`;
    for (let round = 0; round < 3; round++) {
      fs.rmSync(go, { force: true }); fs.writeFileSync(file, JSON.stringify({ node: 'v18', round }));
      const all = Array.from({ length: 6 }, () => p.node(['--input-type=module', '-e', script])); setTimeout(() => fs.writeFileSync(go, ''), 1500);
      const said = (await Promise.all(all)).map((r) => JSON.parse(r.out.trim().split('\n').at(-1)));
      expect(said.filter((r) => r.migrated)).toEqual([{ migrated: true, from: 0, to: 1 }]);
      expect(new Set(said.filter((r) => !r.migrated).map((r) => r.reason))).toEqual(new Set(['current']));
      expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({ schema: 1, env: { node: 'v18', round } });
    }
    // While another process is at it, nothing is touched; and what a newer product wrote stays.
    fs.writeFileSync(file, '{"node":"v18"}'); const lock = `${file}.lock`; fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, host: (await import('node:os')).hostname(), at: Date.now() }));
    const other = await p.node(['--input-type=module', '-e', script]);
    expect(JSON.parse(other.out.trim().split('\n').at(-1))).toEqual({ migrated: false, reason: 'another process is migrating it' }); expect(fs.readFileSync(file, 'utf8')).toBe('{"node":"v18"}');
    fs.rmSync(lock); fs.writeFileSync(file, '{"schema":9,"env":{}}');
    expect(migrateUveState(p.root)).toEqual({ migrated: false, reason: 'unknown-schema' }); expect(fs.readFileSync(file, 'utf8')).toBe('{"schema":9,"env":{}}');
  }, 120_000);

  it('UVE:669 questions are answered from the last checkpoint while an update holds the lock', async () => {
    const p = await gated(); const first = await p.run(); expect([first.verdict, first.uveImpactCheckpoint?.committed], JSON.stringify(first).slice(0, 3000)).toEqual(['PASS', true]);
    const before = fs.readFileSync(p.pointerFile(), 'utf8');
    const lock = p.pointerFile().replace(/\.json$/, '.lock'); const held = JSON.stringify({ pid: process.pid, host: (await import('node:os')).hostname(), at: Date.now() }); fs.writeFileSync(lock, held);
    const answers = await Promise.all([p.plan(), p.plan(), p.plan()]);
    for (const a of answers) { expect(status(a), JSON.stringify(a).slice(0, 4000)).toEqual({ [A]: 'cached', [B]: 'cached' }); expect(a.plan.native.reasons).toEqual([]); }
    expect([fs.readFileSync(lock, 'utf8'), fs.readFileSync(p.pointerFile(), 'utf8')]).toEqual([held, before]); // readers took nothing and changed nothing
    fs.rmSync(lock);
    // And with a real update running at the same time every answer is a whole one: old state or new, never a mixture.
    p.write('src/v.js', src('v', 'edited twice')); await p.refresh();
    const run = p.start(['run', '--changed']); const during = [];
    for (let live = true; live;) { during.push(await p.plan()); live = run.child.exitCode === null; }
    const end = (await run.done).body; // it failed once on a loaded machine without saying why: name the reason
    expect(end.uveImpactCheckpoint?.committed, JSON.stringify({ ...end, plan: undefined })).toBe(true); expect(during.length).toBeGreaterThanOrEqual(2);
    for (const a of during) { expect(['executed', 'cached', 'selected', 'required']).toContain(status(a)[A]); expect(a.plan.native.reasons).toEqual([]); }
  }, 300_000);

  it('UVE:680 damaged, outdated and half-locked state met by two runs at once still ends in real results, and a release cannot skip this check', async () => {
    const p = await gated(); await p.run(); const os = await import('node:os');
    const ptr = p.pointerFile(); const seg = path.join(p.cache, p.pointer().segment); fs.writeFileSync(seg, fs.readFileSync(seg, 'utf8').slice(0, 40));
    for (const { file, rec } of p.evidence()) fs.writeFileSync(file, JSON.stringify({ ...rec, counts: { passed: 99 }, ms: 1 }));
    expect(Object.values(status(await p.plan()))).not.toContain('cached'); // the altered records alone are enough to refuse them
    fs.writeFileSync(path.join(p.root, '.ukit/storage/uve/env.json'), JSON.stringify({ node: 'v18' }));
    const dead = await p.node(['-e', 'console.log(process.pid)']); fs.writeFileSync(ptr.replace(/\.json$/, '.lock'), JSON.stringify({ pid: Number(dead.out), host: os.hostname(), token: 'gone', at: Date.now() }));
    expect(Object.values(status(await p.plan()))).not.toContain('cached');
    const both = await Promise.all([p.run(), p.run()]);
    for (const r of both) { expect(r.verdict, JSON.stringify(r).slice(0, 1500)).toBe('PASS'); expect(status(r)).toEqual({ [A]: 'executed', [B]: 'executed' }); }
    expect(both.filter((r) => r.uveImpactCheckpoint?.committed).length).toBeGreaterThanOrEqual(1);
    const after = await p.plan(); expect(status(after)).toEqual({ [A]: 'cached', [B]: 'cached' }); expect(after.plan.native.reasons).toEqual([]);
    // Every release phase list runs the core lanes, and those take their files from the test runner itself.
    const { releaseSteps, CORE_BATCHES } = await import('../../../scripts/release/release-steps.mjs'); const { listCoreFiles } = await import('../../../scripts/release/run-core-batch.mjs');
    expect(releaseSteps.filter((s) => s.label.startsWith('Core test suite')).length).toBe(CORE_BATCHES);
    expect(listCoreFiles(REPO)).toEqual(expect.arrayContaining(['l1-recovery', 'l1-durability', 'l1-evidence'].map((n) => `tests/trace/b48/${n}.test.js`)));
  }, 300_000);
});
