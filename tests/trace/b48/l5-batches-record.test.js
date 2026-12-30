// @test-size large
// b48 lane 5: what the INSTALLED batch runner (packed UKit, `ukit install`, real vitest processes) does and records.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { batches, commitAll, linkDeps, mkBase, packPrefix, project, readJson, suiteFiles, testFile, write } from './l5-installed.js';

let base; let prefix; let env; let root; let expected; let first;
const SUITE = { a: { fixture: 'db' }, b: { fixture: 'net' }, c: { fixture: 'db' }, d: { fixture: 'net' }, e: { fixture: 'db' }, f: { fixture: 'net' } };
const tree = (dir, skip = /^(node_modules|\.git)(\/|$)/) => {
  const out = {};
  const walk = (rel) => { for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) { const r = rel ? `${rel}/${e.name}` : e.name; if (skip.test(r)) continue; if (e.isDirectory()) walk(r); else if (e.isFile()) out[r] = fs.readFileSync(path.join(dir, r), 'utf8'); } };
  walk('');
  return out;
};
const runs = (ops) => ops.filter((o) => /#\d+$/.test(o.n)).map((o) => o.n).sort();
const setups = (ops) => ops.filter((o) => o.n.startsWith('setup:'));

beforeAll(() => {
  base = mkBase('record');
  prefix = packPrefix(base);
  env = { ...prefix.env, UKIT_UVE_SLOTS_DIR: path.join(base, 'slots') };
  root = project(base, 'p', suiteFiles(SUITE, ['db', 'net']), prefix);
  linkDeps(root);
  commitAll(root);
  // written before anything has run: what a default run must look like
  expected = write(base, 'expected.json', JSON.stringify({ files: 6, tests: 12, batches: 1, workers: 1, exit: 0, maxPeakMb: 1024, writes: '.ukit/storage/' }));
  const before = tree(root);
  const r = batches(root, ['run', '--json'], env);
  first = { ...r, before, after: tree(root) };
}, 240_000);
afterAll(() => { fs.rmSync(base, { recursive: true, force: true }); });

describe('b48 l5: installed batch runner, observed', () => {
  it('V5-16:414 the expectation written before the run matches the output inspected afterwards', () => {
    const want = readJson(expected);
    expect(fs.statSync(expected).mtimeMs).toBeLessThan(Date.parse(first.json.startedAt) + 1);
    expect({ files: first.json.inventory.files, tests: first.json.inventory.tests, batches: first.json.batches.planned, workers: first.json.workers, exit: first.code }).toEqual({ files: want.files, tests: want.tests, batches: want.batches, workers: want.workers, exit: want.exit });
    expect(first.json.maxBatchRssMb).toBeLessThan(want.maxPeakMb);
  });

  it('V5-16:213 trigger, input, return value and side effects of a run are all recorded by the runner itself', () => {
    const dir = path.join(root, first.json.runDir);
    const manifest = readJson(path.join(dir, 'manifest.json'));
    // trigger: the run id names the mode; input: exact files and ids handed to vitest
    expect(first.json.runId).toMatch(/^run-\d{4}-/);
    expect(manifest).toMatchObject({ framework: 'vitest', workers: 1, files: Object.keys(SUITE).map((n) => `tests/s/${n}.test.js`) });
    expect(manifest.ids).toHaveLength(12);
    // return value: same verdict in stdout, exit code and the stored summary
    const stored = readJson(path.join(dir, 'summary.json'));
    expect([first.code, first.json.exitCode, stored.exitCode, stored.verdict]).toEqual([0, 0, 0, 'PASS']);
    // side effects: nothing but UKit's own storage changed, and the history it feeds forward was written
    const changed = Object.keys({ ...first.before, ...first.after }).filter((f) => first.before[f] !== first.after[f] && f !== 'ops.log');
    expect(changed.filter((f) => !f.startsWith('.ukit/storage/'))).toEqual([]);
    expect(changed).toContain('.ukit/storage/test-batches/history.json');
    expect(Object.keys(JSON.parse(first.after['.ukit/storage/test-batches/history.json']).files)).toHaveLength(6);
  });

  it('V5-16:409 every intended case executes exactly once; a shared worker removes the repeated fixture setup only', () => {
    const intended = Object.keys(SUITE).flatMap((n) => [`${n}#0`, `${n}#1`]).sort();
    expect(runs(first.ops)).toEqual(intended);
    expect(setups(first.ops)).toHaveLength(6); // one per file in the default isolated mode
    const shared = batches(root, ['run', '--json', '--fixture-affinity', '--persistent-workers'], env);
    expect(shared.code).toBe(0);
    expect(runs(shared.ops)).toEqual(intended);
    expect(setups(shared.ops).map((o) => o.n).sort()).toEqual(['setup:db', 'setup:net']);
    expect(shared.json.persistentWorkers).toEqual({ reusedBatches: 2, fallbacks: [], retired: false });
  });

  it('V5-13:141 current grouping is by name; fixture affinity groups files by the fixture they load, side-effect imports included', () => {
    const plan = (...a) => batches(root, ['plan', '--json', ...a], env).json.batches.map((b) => b.files.map((f) => path.basename(f, '.test.js')).join(''));
    expect(plan('--batch-files', '3')).toEqual(['abc', 'def']); // mixes both fixtures in each process
    expect(plan('--batch-files', '3', '--fixture-affinity')).toEqual(['ace', 'bdf']);
    // the run follows the plan: one subprocess tree per batch, scheduled one after the other
    const r = batches(root, ['run', '--json', '--batch-files', '3', '--fixture-affinity', '--persistent-workers'], env);
    const pidsOf = (names) => new Set(r.ops.filter((o) => names.includes(o.n[0]) && /#/.test(o.n)).map((o) => o.pid));
    expect([...pidsOf('ace')].some((p) => pidsOf('bdf').has(p))).toBe(false);
    const at = (names) => r.ops.filter((o) => names.includes(o.n[0]) && /#/.test(o.n)).map((o) => o.at);
    expect(Math.max(...at('ace'))).toBeLessThanOrEqual(Math.min(...at('bdf')));
  }, 60_000);

  it('V5-16:415 batching preserves the unbatched suite: same ids, same outcomes, same failure and exit status', () => {
    const p = project(base, 'mixed', suiteFiles({ ok: {}, bad: { fail: 1 }, zed: { cases: 3 } }), prefix);
    linkDeps(p); commitAll(p);
    const out = path.join(base, 'direct.json');
    const direct = spawnSync(process.execPath, [path.join(p, 'node_modules/vitest/vitest.mjs'), 'run', '--reporter=json', `--outputFile=${out}`], { cwd: p, env, encoding: 'utf8', timeout: 120_000 });
    const plain = Object.fromEntries(readJson(out).testResults.flatMap((f) => f.assertionResults.map((a) => [`${path.basename(f.name)} ${a.title}`, a.status])));
    const r = batches(p, ['run', '--json', '--batch-files', '1'], env);
    expect(r.json.batches).toMatchObject({ planned: 3, completed: 3 });
    const batched = Object.fromEntries(fs.readdirSync(path.join(p, r.json.runDir)).filter((d) => d.startsWith('batch-')).flatMap((d) => readJson(path.join(p, r.json.runDir, d, 'report.json')).testResults.flatMap((f) => f.assertionResults.map((a) => [`${path.basename(f.name)} ${a.title}`, a.status]))));
    expect(batched).toEqual(plain);
    expect(Object.keys(plain)).toHaveLength(7);
    expect(runs(r.ops)).toEqual(['bad#0', 'bad#1', 'ok#0', 'ok#1', 'zed#0', 'zed#1', 'zed#2']);
    expect(r.json.failedIds).toEqual(['tests/s/bad.test.js > case 1']);
    expect([direct.status, r.code]).toEqual([1, 1]);
  }, 60_000);

  it('V5-13:152 a resource control records what triggered it, on which input, its return value and its side effects', () => {
    write(root, 'tests/s/a.test.js', testFile('a', { ms: 30_000 }));
    // 10 s (was 3 s): on a loaded CI runner the healthy d/e/f batch's vitest start-up alone passed 3 s and timed out too.
    const r = batches(root, ['run', '--json', '--batch-files', '3', '--timeout-ms', '10000'], env);
    write(root, 'tests/s/a.test.js', testFile('a', SUITE.a));
    // trigger and input: the 10000 ms limit on the batch that holds a.test.js (which sleeps 30 s)
    const hit = r.json.infraFailures;
    expect(hit).toHaveLength(1);
    expect(hit[0]).toMatchObject({ kind: 'timeout', error: 'timed out after 10000 ms' });
    expect(hit[0].files).toContain('tests/s/a.test.js');
    // return value: never green
    expect([r.code, r.json.verdict]).toEqual([2, 'INCOMPLETE']);
    // side effects: the timed-out process tree is gone and the other batch still ran to completion
    const pid = r.ops.find((o) => o.n === 'a#0').pid;
    expect(() => process.kill(pid, 0)).toThrow();
    expect(r.ops.some((o) => o.n === 'a#0:end')).toBe(false);
    expect(r.json.batches).toMatchObject({ planned: 2, completed: 1, incomplete: [hit[0].batch] });
    expect(r.json.unaccounted.some((id) => id.startsWith('tests/s/a.test.js'))).toBe(true);
  }, 60_000);

  it('V5-13:156 a control the adapter cannot observe or execute is reported as unknown or not run, never as zero or passed', () => {
    write(root, 'tests/s/a.test.js', testFile('a', { ms: 30_000 }));
    const r = batches(root, ['run', '--json', '--timeout-ms', '3000'], env);
    write(root, 'tests/s/a.test.js', testFile('a', SUITE.a));
    // not observable: the memory of a killed batch
    expect(r.json.batchDetail[0]).toMatchObject({ peakMb: null, peakSource: 'unknown', complete: false });
    expect(r.json.maxBatchRssMb).toBeNull();
    // not executed: every case is listed as unaccounted and none is counted as passed
    expect(r.json.unaccounted).toHaveLength(12);
    expect(r.json.counts.passed).toBe(0);
    // worker reuse is declared unsupported by the adapter, with the reason
    expect(first.json.isolationPolicy).toMatchObject({ mode: 'fresh-process-batch' });
    expect(first.json.isolationPolicy.reasons.join(' ')).toMatch(/reuseSafe=false \(.+\)/);
  }, 60_000);

  it('V5-16:420 a project the runner does not apply to is recorded as such with its condition, and nothing is run', () => {
    const p = project(base, 'none', { 'package.json': '{"name":"none","scripts":{"test":"node t.js"}}', 't.js': "require('fs').writeFileSync('ran','1')\n" }, prefix);
    const r = batches(p, ['run', '--json'], env);
    expect(r.code).toBe(2);
    expect(r.json).toMatchObject({ verdict: 'INCOMPLETE', exitCode: 2, timing: { executionMs: 0 }, error: expect.stringContaining('no supported test framework detected (pytest, vitest, jest, cargo, go, junit, playwright)') });
    expect(fs.existsSync(path.join(p, 'ran'))).toBe(false);
    // the condition is the scope: the same project becomes applicable once it declares a supported framework
    write(p, 'package.json', '{"name":"none","type":"module","devDependencies":{"vitest":"^2"}}');
    write(p, 'x.test.js', "import { it } from 'vitest';\nit('x', () => {});\n");
    linkDeps(p);
    expect(batches(p, ['run', '--json'], env)).toMatchObject({ code: 0, json: { verdict: 'PASS', counts: { passed: 1 } } });
  }, 60_000);
});
