// Worker reuse and shared fixtures: what the shipped runner really does with vitest processes, module state and leftovers.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ADAPTERS, benchReuseDecision, isolationPolicy } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { REPO } from '../b27/_uve-fixture.js';
import { project } from './l1-kit.js';

const open = []; afterEach(() => { for (const p of open.splice(0)) p.cleanup(); });
// The set-up id is made when the helper loads; each test writes the one it got (collection also loads files, but runs no test).
const HELPER = "import { appendFileSync } from 'node:fs';\nconst id = `${process.pid} ${Math.random()}`;\nexport const db = () => { appendFileSync(process.env.L1_LOG, `${id}\\n`); return 1; };\n";
const uses = (h) => `import { it, expect } from 'vitest';\nimport { db } from './helpers/${h}.js';\nit('uses it', () => expect(db()).toBe(1));\n`;
const SHARED = { 'tests/helpers/db.js': HELPER, 'tests/one.test.js': uses('db'), 'tests/two.test.js': uses('db') };
// Both files check for a clean start and then leak through a source module, so whichever runs second meets the other's state.
const LEAKY = {
  'src/store.js': 'export const store = { n: 0 };\n',
  'src/leak.js': "import { store } from './store.js';\nexport const state = () => [store.n, globalThis.leaked ?? 0];\nexport const leak = (kind) => { if (kind === 'module') store.n += 1; else globalThis.leaked = 1; };\n",
};
const leaky = (kind) => `import { it, expect } from 'vitest';\nimport { leak, state } from '../src/leak.js';\nit('starts clean', () => { const s = state(); leak('${kind}'); expect(s).toEqual([0, 0]); });\n`;
const plain = "import { it, expect } from 'vitest';\nit('ok', () => expect(1).toBe(1));\n";

async function scene(files) {
  const p = await project(files, { index: false }); open.push(p);
  p.log = path.join(p.home, 'log');
  p.setups = () => fs.readFileSync(p.log, 'utf8').trim().split('\n');
  p.pids = () => [...new Set(p.setups().map((l) => l.split(' ')[0]))];
  p.go = async (...args) => { fs.writeFileSync(p.log, ''); const r = (await p.json(['run', '--framework', 'vitest', ...args], { L1_LOG: p.log })).body; return { ...r, manifest: JSON.parse(fs.readFileSync(path.join(p.runDir(r), 'manifest.json'), 'utf8')) }; };
  return p;
}
const alive = (pid) => { try { process.kill(Number(pid), 0); return true; } catch { return false; } };
const groups = (r) => r.manifest.batches.map((b) => b.files.map((f) => path.basename(f, '.test.js')).sort().join('+')).sort();

describe('UVE worker reuse in the shipped runner', () => {
  it('UVE:627 UVE:634 UVE:635 grouping files by shared fixture is separate from reusing the process that initialised it', async () => {
    const p = await scene({ ...SHARED, 'tests/other.test.js': plain });
    const grouped = await p.go('--fixture-affinity');
    expect([grouped.verdict, groups(grouped)]).toEqual(['PASS', ['one+two', 'other']]);
    expect([new Set(p.setups()).size, p.pids().length]).toEqual([2, 2]); // same batch, yet each file set the fixture up in its own process
    expect(grouped.persistentWorkers).toBeUndefined();
    const reused = await p.go('--persistent-workers');
    expect([reused.verdict, groups(reused)]).toEqual(['PASS', ['one+two', 'other']]);
    expect([p.setups().length, new Set(p.setups()).size]).toEqual([2, 1]); // one process, one set-up, both files
    expect(reused.persistentWorkers).toMatchObject({ reusedBatches: 2, fallbacks: [], retired: false });
  }, 120_000);

  it('UVE:636 different fixtures, a different test configuration or changed process state are never put in one reused worker', async () => {
    const p = await scene({
      ...SHARED, 'tests/helpers/web.js': HELPER, 'tests/web.test.js': uses('web'),
      'tests/env.test.js': `process.env.MODE = 'x';\n${uses('db')}`,
      'ui/vitest.config.js': 'export default {};\n', 'ui/screen.test.js': plain, 'tests/bare.test.js': plain,
    });
    const r = await p.go('--persistent-workers');
    expect(r.verdict).toBe('PASS');
    expect(groups(r)).toEqual(['bare', 'env', 'one+two', 'screen', 'web']);
    expect(r.persistentWorkers.reusedBatches).toBe(4); // the file that writes process.env runs in a fresh process
  }, 120_000);

  it('UVE:640 a group that shared one worker is split as soon as one of its files comes to depend on something else', async () => {
    const p = await scene({ ...SHARED, 'tests/helpers/web.js': HELPER });
    const before = await p.go('--persistent-workers'); expect([before.verdict, groups(before), new Set(p.setups()).size]).toEqual(['PASS', ['one+two'], 1]);
    p.write('tests/two.test.js', uses('web')); // now it needs the other fixture
    const after = await p.go('--persistent-workers'); expect([after.verdict, groups(after), new Set(p.setups()).size]).toEqual(['PASS', ['one', 'two'], 2]);
    p.write('tests/two.test.js', `process.env.MODE = 'x';\n${uses('db')}`); // the same fixture again, but it changes the state of its process
    const env = await p.go('--persistent-workers'); expect([env.verdict, groups(env), p.pids().length]).toEqual(['PASS', ['one', 'two'], 2]);
  }, 180_000);

  it.each([['UVE:629 module singleton', 'module'], ['UVE:628 global variable', 'global']])('%s left by one file is found by the next one, the clean process decides and the worker is retired', async (_, kind) => {
    const p = await scene({ ...LEAKY, 'tests/a.test.js': leaky(kind), 'tests/b.test.js': leaky(kind), 'tests/c.test.js': plain, 'tests/d.test.js': plain });
    const r = await p.go('--persistent-workers', '--batch-files', '2');
    expect(groups(r)).toEqual(['a+b', 'c+d']);
    expect(r.verdict).toBe('PASS');
    expect(r.persistentWorkers).toMatchObject({ retired: true, reusedBatches: 1, recycled: 'dirty: hygiene check found a leak' });
    expect(r.persistentWorkers.fallbacks).toEqual([{ index: r.manifest.batches.find((b) => b.files.some((f) => f.endsWith('a.test.js'))).index, reason: 'contamination: fresh process is cleaner than reused worker', reusedFailures: 1, freshFailures: 0 }]);
  }, 120_000);

  it('UVE:626 UVE:649 UVE:646 UVE:621 without any option the runner itself picks separate processes, so module, global and timer state cannot carry over, and says why', async () => {
    const timer = "import { it, expect } from 'vitest';\nimport { leak, state } from '../src/leak.js';\nit('starts clean', () => { const s = [...state(), process.getActiveResourcesInfo().filter((x) => x === 'Timeout').length > 5]; leak('module'); leak('global'); for (let i = 0; i < 9; i += 1) setTimeout(() => {}, 1e6); expect(s).toEqual([0, 0, false]); });\n";
    const p = await scene({ ...LEAKY, 'tests/a.test.js': timer, 'tests/b.test.js': timer });
    const r = await p.go();
    expect([r.verdict, groups(r)]).toEqual(['PASS', ['a+b']]);
    expect(r.persistentWorkers).toBeUndefined();
    expect(r.manifest.isolationPolicy).toEqual({ mode: 'fresh-process-batch', reasons: ['manifest reuseSafe=false (module/global state may leak when pools or isolate are relaxed)', 'no bench evidence for reuse'] });
    const forced = await p.go('--persistent-workers');
    expect(forced.manifest.isolationPolicy).toEqual({ mode: 'persistent-reuse', reasons: [expect.stringContaining('persistentWorkers=true')] });
    expect(forced.persistentWorkers.fallbacks[0].reason).toMatch(/^contamination/);
  }, 120_000);

  it('UVE:633 every runner without a proven reuse mode, and an unknown one, stays on fresh processes even when reuse is requested', () => {
    const names = Object.keys(ADAPTERS).filter((n) => n !== 'vitest');
    expect(names.sort()).toEqual(['cargo', 'go', 'jest', 'junit', 'playwright', 'pytest']);
    for (const n of [...names, 'some-new-runner']) expect([n, isolationPolicy(n, { persistent: true }).mode]).toEqual([n, 'fresh-process-batch']);
    expect(isolationPolicy('some-new-runner', { persistent: true }).reasons).toEqual(['no capability manifest for some-new-runner: unknown isolation, fresh process']);
  });

  it('UVE:645 no worker, and nothing a test started in it, is still running after a reused run ends', async () => {
    const helper = "import { appendFileSync } from 'node:fs';\nimport { spawn } from 'node:child_process';\nexport const db = () => { const c = spawn(process.execPath, ['-e', 'require(\"node:net\").createServer().listen(0)'], { stdio: 'ignore' }); appendFileSync(process.env.L1_LOG, `${process.pid} w\\n${c.pid} c\\n`); return 1; };\n";
    const p = await scene({ ...SHARED, 'tests/helpers/db.js': helper });
    const r = await p.go('--persistent-workers');
    expect(r.persistentWorkers.reusedBatches).toBe(1);
    expect(p.pids()).toHaveLength(3); // one worker and one child per file
    expect(p.pids().map(alive)).toEqual([false, false, false]);
  }, 120_000);

  it('UVE:639 UVE:647 UVE:650 the recorded comparison ran the same tests in every mode, prices a one-file change, and only speed without any difference qualifies', () => {
    const ev = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/uve-isolation-bench.json'), 'utf8'));
    expect(new Set(Object.values(ev.modes).map((m) => m.tests)).size).toBe(1);
    expect([new Set(ev.files).size, ev.modes.freshProcessPerFile.processes, ev.modes.persistentReuse.processes]).toEqual([20, 20, 1]);
    const i = ev.batchSizing.invalidation;
    expect([i.rerunSmallBatchFiles, i.rerunLargeBatchFiles, i.extraMsForLarge]).toEqual([4, 20, i.rerunLargeBatchMs - i.rerunSmallBatchMs]);
    const m = ev.modes; const codes = [m.persistentReuse.code, m.persistentReuseReversed.code];
    const input = { batchMs: ev.decision.batchMsObservations, reuseMs: [m.persistentReuse.ms, m.persistentReuseReversed.ms], orderDiffs: ev.orderDependence, batchCode: m.oneProcessPerBatch.code, reuseCodes: codes };
    expect(benchReuseDecision(input)).toMatchObject({ persistentReuse: true, speedupVsBatch: ev.decision.speedupVsBatch });
    expect(benchReuseDecision({ ...input, orderDiffs: { ...ev.orderDependence, reuseForwardVsReversed: [{ id: 'x' }] } }).persistentReuse).toBe(false);
    expect(benchReuseDecision({ ...input, reuseCodes: [0, 1] }).persistentReuse).toBe(false);
    expect(benchReuseDecision({ ...input, reuseMs: [input.batchMs[3] * 0.9] }).persistentReuse).toBe(false);
    expect(isolationPolicy('vitest', { evidence: ev }).mode).toBe('fresh-process-batch'); // a good sample still needs the adapter's own reuse declaration
  });
});
