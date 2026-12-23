// @test-size large
// The native program as the execution controller of a test run (UVE:501, 504, 691): the same verdicts as the JavaScript path over
// every way a batch can end, and what happens when one side of the run disappears. Real runs through the shipped command.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { project, until } from './l1-kit.js';
import { CLI } from '../b27/_uve-fixture.js';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';

const posix = it.skipIf(process.platform === 'win32');
const head = "import fs from 'node:fs';\nimport { spawn } from 'node:child_process';\nimport { expect, it } from 'vitest';\nconst mark = (...pids) => { fs.writeFileSync(`${process.env.MARK}.part`, JSON.stringify(pids)); fs.renameSync(`${process.env.MARK}.part`, process.env.MARK); };\n";
// A child that has a child of its own; the test file notes all three.
const TREE = "const { spawn } = require('node:child_process');\nconst c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });\nprocess.send(c.pid); setTimeout(() => {}, 60000);\n";
const grow = "const c = spawn(process.execPath, ['tools/tree.cjs'], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] }); const inner = await new Promise((r) => c.once('message', r)); mark(process.pid, c.pid, inner); c.disconnect(); c.unref();";
const files = {
  'tools/tree.cjs': TREE,
  'tests/pass.test.js': `${head}it('one', () => {}); it('two', () => {}); it.${'skip'}('three', () => {});\n`,
  'tests/fail.test.js': `${head}it('good', () => {}); it('bad', () => { expect(1).toBe(2); });\n`,
  'tests/broken.test.js': `${head}throw new Error('not loadable');\n`,
  'tests/hang.test.js': `${head}it('hangs', async () => { ${grow} await new Promise(() => {}); }, 120_000);\n`,
  'tests/nested.test.js': `${head}it('leaves a tree', async () => { ${grow} });\n`,
  'tests/crash.test.js': `${head}it('dies', () => { process.kill(process.ppid, 'SIGKILL'); process.kill(process.pid, 'SIGKILL'); });\n`,
  'tests/loud.test.js': `${head}it('loud', () => { for (let i = 0; i < 40; i += 1) process.stdout.write('y'.repeat(49_999) + '\\n'); });\n`,
  'tests/db/a.test.js': `${head}it('a', async () => { fs.appendFileSync(process.env.MARK, 'in '); await new Promise((r) => setTimeout(r, 200)); fs.appendFileSync(process.env.MARK, 'out '); });\n`,
};
files['tests/db/b.test.js'] = files['tests/db/a.test.js'];
let p; let n = 0;
beforeAll(async () => { p = await project(files, { index: false }); });
afterAll(() => p?.cleanup());

const bin = resolveHostBinary(); const NATIVE = { UKIT_NATIVE_BIN: bin }; const JS = { UKIT_NATIVE: '0', UKIT_NATIVE_BIN: '' };
const run = (names, env, more = []) => {
  const mark = path.join(p.home, `mark-${(n += 1)}`);
  const child = spawn(process.execPath, [CLI, 'run', '--json', '--root', p.root, '--batch-files', '1', ...more, '--', ...names.map((f) => `tests/${f}.test.js`)], { cwd: p.root, env: { ...process.env, ...p.env, MARK: mark, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.resume();
  const done = new Promise((r) => child.on('close', (status, signal) => { let body = null; try { body = JSON.parse(out); } catch { /* killed */ } r({ status, signal, body, out, mark }); }));
  return { child, done, mark };
};
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const pids = (r) => JSON.parse(fs.readFileSync(r.mark, 'utf8'));
const started = (r) => until(() => fs.existsSync(r.mark));
const ended = (list) => until(() => !list.some(alive), 20_000);
// What a run says, without what may differ between two runs of the same thing.
const said = ({ status, body }) => ({
  status, verdict: body.verdict, counts: body.counts, failed: body.failedIds, unaccounted: body.unaccounted, incomplete: body.batches.incomplete, notRun: body.batches.notRun, cancelled: body.cancelled ?? null, failFast: body.failFast ?? null,
  batches: body.batchDetail.map((b) => ({ index: b.index, files: b.files, reported: b.reported, complete: b.complete, silent: b.silentFiles, status: b.receipt?.status, released: b.receipt?.resourcesReleasable, error: b.error })),
});
const both = async (names, { more = [], during = null, after = null, env = {} } = {}) => {
  const out = [];
  for (const side of [NATIVE, JS]) {
    const r = run(names, { ...side, ...env }, more); if (during) await during(r);
    const end = await r.done; expect(end.body?.execution, end.out).toBeTruthy(); if (after) await after(end); out.push(end);
  }
  expect(out.map((r) => r.body.execution.backend)).toEqual(['native', 'js']);
  expect(said(out[0])).toEqual(said(out[1]));
  return out[0];
};

describe('the native program runs the batches', () => {
  it('UVE:501 passes, failures, files that do not load and two megabytes of output end as on the JavaScript path', async () => {
    const ok = await both(['pass', 'loud'], { after: ({ body }) => { const sizes = [1, 2].map((i) => fs.statSync(path.join(p.root, body.runDir, `batch-00${i}`, 'output.log')).size); expect(Math.max(...sizes)).toBeGreaterThan(2_000_000); } });
    expect(ok).toMatchObject({ status: 0, body: { verdict: 'PASS', counts: { passed: 3, skipped: 1 } } });
    const bad = await both(['pass', 'fail', 'broken']);
    expect(bad).toMatchObject({ status: 1, body: { verdict: 'FAIL', failedIds: ['tests/fail.test.js > bad'], batches: { notRun: [] } } });
  }, 120_000);
  it('UVE:501 the first failure ends a fail-fast run, and what was not started is named', async () => {
    const r = await both(['fail', 'pass', 'loud'], { more: ['--fail-fast', '--focus', 'tests/fail.test.js'] });
    expect(r).toMatchObject({ status: 1, body: { verdict: 'FAIL', batchDetail: [{ index: 1, complete: true }], batches: { notRun: [2, 3] } } });
  }, 120_000);
  posix('UVE:501 a crash, a batch over its time and a file over its time are incomplete, and nothing of their trees is left', async () => {
    const dead = await both(['crash', 'pass']);
    expect(dead).toMatchObject({ status: 2, body: { verdict: 'INCOMPLETE', counts: { passed: 2 } } });
    const over = await both(['hang'], { more: ['--timeout-ms', '4000'], after: async (r) => ended(pids(r)) });
    expect(over.body).toMatchObject({ verdict: 'INCOMPLETE', batchDetail: [{ error: 'timed out after 4000 ms', receipt: { status: 'timeout', resourcesReleasable: true } }] });
    const file = await both(['hang'], { more: ['--file-timeout-ms', '3000'], after: async (r) => ended(pids(r)) });
    expect(file.body.batchDetail[0].error).toBe('tests/hang.test.js ran for more than 3000 ms, the limit for one file');
  }, 120_000);
  posix('UVE:501 a cancelled run stops its whole tree, names what it did not start and says who cancelled it', async () => {
    const r = await both(['hang', 'pass'], { more: ['--focus', 'tests/hang.test.js'], during: async (x) => { await started(x); x.child.kill('SIGINT'); }, after: (x) => ended(pids(x)) });
    expect(r).toMatchObject({ status: 2, body: { verdict: 'INCOMPLETE', cancelled: { signal: 'SIGINT', completedBatches: [], notRun: [2] }, batchDetail: [{ error: 'cancelled by SIGINT', receipt: { resourcesReleasable: true } }] } });
  }, 120_000);
  it('UVE:501 UVE:691 a passing test that leaves processes behind passes, and they are gone before the run ends', async () => {
    // Windows: only the job object of the native program knows a process whose parent has ended; the JavaScript path has no such record.
    const r = await (process.platform === 'win32' ? run(['nested'], NATIVE).done : both(['nested'], { after: (x) => { expect(pids(x)).toHaveLength(3); return ended(pids(x)); } }));
    expect(pids(r)).toHaveLength(3); await ended(pids(r));
    expect(r.body.verdict).toBe('PASS');
  }, 120_000);
  it('UVE:504 batches run side by side only when the project allows it, and never two that need the same exclusive resource', async () => {
    const order = async (config) => { p.config(config); const r = await both(['db/a', 'db/b'], { after: (x) => { x.body.order = fs.readFileSync(x.mark, 'utf8').trim(); } }); expect(r.body.verdict).toBe('PASS'); return r.body; };
    expect(await order({})).toMatchObject({ order: 'in out in out', execution: { parallel: 1 } });
    expect(await order({ parallelBatches: 2 })).toMatchObject({ execution: { parallel: 2 } });
    expect(await order({ parallelBatches: 2, exclusiveResources: { 'port:5432': ['tests/db/'] } })).toMatchObject({ order: 'in out in out', execution: { parallel: 2 } });
    p.config({});
  }, 120_000);
  it('UVE:501 UVE:691 when the calling process is killed, the native program ends every process of the batch and removes its scratch folder', async () => {
    const r = run(['hang'], NATIVE); await started(r); const tree = pids(r);
    const runs = path.join(p.storage, 'runs'); const scratch = () => fs.readdirSync(runs).map((d) => path.join(runs, d, 'batch-001', 'tmp')).filter((d) => fs.existsSync(d));
    expect(tree.every(alive)).toBe(true); expect(scratch()).toHaveLength(1);
    r.child.kill('SIGKILL'); await r.done; await ended(tree); await until(() => !scratch().length, 20_000);
  }, 120_000);
  posix('UVE:501 when the native program is killed, its batch is incomplete, its processes are stopped and nothing more is started', async () => {
    const r = run(['hang', 'pass'], NATIVE, ['--focus', 'tests/hang.test.js']); await started(r); const tree = pids(r);
    const rows = spawnSync('ps', ['-A', '-o', 'pid=,ppid=,comm='], { encoding: 'utf8' }).stdout.split('\n').map((l) => l.trim().split(/\s+/));
    const own = rows.filter(([, parent, name]) => Number(parent) === r.child.pid && path.basename(name ?? '').startsWith('ukit-native')); expect(own).toHaveLength(1);
    process.kill(Number(own[0][0]), 'SIGKILL');
    const { status, body } = await r.done;
    expect({ status, verdict: body.verdict, notRun: body.batches.notRun, error: body.batchDetail[0].error, execution: body.execution }).toMatchObject({ status: 2, verdict: 'INCOMPLETE', notRun: [2], error: 'the native program ended during the batch (crashed)', execution: { backend: 'native', reason: 'crashed' } });
    await ended(tree);
  }, 120_000);
});
