// @test-size large
// b48 lane 5: settings, ownership, limits and capability changes of the INSTALLED batch runner (packed UKit, real vitest).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { batches, commitAll, linkDeps, mkBase, packPrefix, project, readJson, sha256, suiteFiles, testFile, ukit, write } from './l5-installed.js';

const RUNNER = '.claude/ukit/index/test-batches.mjs';
const CONFIG = '.ukit/storage/test-batches.json';
let base; let prefix; let env; let root;
const SLOW = { ms: 400, cases: 1 };
const names = ['a', 'b', 'c', 'd', 'e', 'f'];
const outcomes = (r) => Object.fromEntries(Object.entries(r.json.fileResults).map(([f, v]) => [f, [v.passed ?? null, v.failed ?? null]]));
/** Highest number of cases that were executing at the same moment. */
const overlap = (ops) => {
  const ev = ops.filter((o) => /#/.test(o.n)).map((o) => [o.at, o.n.endsWith(':end') ? -1 : 1]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let cur = 0; let max = 0; for (const [, d] of ev) { cur += d; max = Math.max(max, cur); } return max;
};
const settings = (value) => write(root, CONFIG, JSON.stringify(value));
const holdSlot = (dir) => { fs.mkdirSync(dir, { recursive: true }); write(dir, 'slot-0.slot', JSON.stringify({ pid: process.pid, host: os.hostname(), project: '/other/project', startedAt: new Date().toISOString(), token: 'other-owner' })); };

beforeAll(() => {
  base = mkBase('limits');
  prefix = packPrefix(base);
  env = { ...prefix.env, UKIT_UVE_SLOTS_DIR: path.join(base, 'slots') };
  root = project(base, 'p', suiteFiles(Object.fromEntries(names.map((n) => [n, SLOW]))), prefix);
  linkDeps(root);
  commitAll(root);
}, 240_000);
afterAll(() => { fs.rmSync(base, { recursive: true, force: true }); });

describe('b48 l5: installed batch runner, settings and limits', () => {
  it('V5-13:348 the caller resolves to the packed runner of the packed version before its result counts', () => {
    const shipped = path.join(prefix.pkg, 'template_project', RUNNER);
    expect(sha256(path.join(root, RUNNER))).toBe(sha256(shipped));
    expect(ukit(prefix, root, ['--version']).stdout).toContain(prefix.version);
    const skill = fs.readFileSync(path.join(root, '.claude/skills/testing-quality/SKILL.md'), 'utf8') + fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
    const called = /node (\.claude\/\S+test-batches\.mjs) run/.exec(skill)[1]; // the command installed guidance tells an agent to use
    expect(called).toBe(RUNNER);
    const r = spawnSync(process.execPath, [called, 'run', '--json'], { cwd: root, env, encoding: 'utf8', timeout: 120_000 });
    expect(JSON.parse(r.stdout)).toMatchObject({ verdict: 'PASS', reported: 6, workers: 1 });
    expect(JSON.parse(r.stdout).maxBatchRssMb).toBeLessThan(1024);
  }, 60_000);

  it('V5-13:336 the installed audit reports the portfolio of the installed project', () => {
    write(root, 'tests/s/huge.test.js', testFile('huge', { cases: 41 }));
    const r = batches(root, ['audit', '--json'], env);
    fs.rmSync(path.join(root, 'tests/s/huge.test.js'));
    expect(r.code).toBe(1);
    expect(r.json).toMatchObject({ verdict: 'FAIL', files: 7 });
    expect(r.json.errors.map((e) => [e.file, e.message.includes('41')])).toContainEqual(['tests/s/huge.test.js', true]);
    expect(batches(root, ['audit', '--json'], env)).toMatchObject({ code: 0, json: { verdict: 'PASS', files: 6 } });
  }, 60_000);

  it('V5-13:334 error, wait and recovery each have their own status', () => {
    write(root, 'tests/s/a.test.js', testFile('a', { fail: 0 }));
    const bad = batches(root, ['run', '--json', '--batch-files', '3'], env);
    expect([bad.code, bad.json.verdict, bad.json.failedIds]).toEqual([1, 'FAIL', ['tests/s/a.test.js > case 0']]);
    // another live owner holds the only slot: the run says who it waited for and does not start
    const slots = path.join(base, 'held');
    holdSlot(slots);
    const busy = batches(root, ['run', '--json'], { ...env, UKIT_UVE_SLOTS_DIR: slots, UKIT_UVE_MAX_SLOTS: '1', UKIT_UVE_SLOT_TIMEOUT_MS: '900' });
    expect([busy.code, busy.json.verdict]).toEqual([2, 'INCOMPLETE']);
    expect(busy.json.error).toContain(`all 1 slots held; held by ${process.pid}`);
    expect(busy.ops).toEqual([]);
    // recovery: the previously failing file is scheduled first and the run turns green
    write(root, 'tests/s/a.test.js', testFile('a', SLOW));
    const good = batches(root, ['run', '--json', '--batch-files', '3'], env);
    expect([good.code, good.json.verdict, good.json.failedIds]).toEqual([0, 'PASS', []]);
    expect(good.ops[0].n).toBe('a#0');
  }, 60_000);

  it('V5-13:359 the installed runner enforces worker and time limits', () => {
    const two = batches(root, ['run', '--json', '--workers', '2', '--batch-files', '3'], env);
    expect(two.json).toMatchObject({ verdict: 'PASS', workers: 2 });
    expect(overlap(two.ops)).toBe(2);
    const slow = batches(root, ['run', '--json', '--timeout-ms', '300'], env);
    expect(slow.json).toMatchObject({ verdict: 'INCOMPLETE', infraFailures: [{ kind: 'timeout' }] });
  }, 60_000);

  it('V5-13:150 stored settings drive allocation and scheduling, an argument overrides them, a held slot is respected', () => {
    settings({ batchFiles: 2, workers: 1, budgets: { unit: { file: 1 } } });
    const stored = batches(root, ['run', '--json'], env);
    expect(stored.json).toMatchObject({ workers: 1, batches: { planned: 3 } });
    expect(overlap(stored.ops)).toBe(1);
    expect(batches(root, ['run', '--json', '--workers', '3'], env).json).toMatchObject({ workers: 3, batches: { planned: 1 } });
    const slots = path.join(base, 'held2');
    holdSlot(slots);
    const before = fs.readFileSync(path.join(slots, 'slot-0.slot'), 'utf8');
    expect(batches(root, ['run', '--json'], { ...env, UKIT_UVE_SLOTS_DIR: slots, UKIT_UVE_MAX_SLOTS: '1', UKIT_UVE_SLOT_TIMEOUT_MS: '600' }).json.busy).toBe(true);
    expect(fs.readFileSync(path.join(slots, 'slot-0.slot'), 'utf8')).toBe(before); // never taken from its live owner
    fs.rmSync(path.join(root, CONFIG));
  }, 60_000);

  it('V5-16:211 custom settings and project-owned files survive a reinstall and a run; a guarded path changed by a test is UNSAFE', () => {
    settings({ batchFiles: 3, guard: ['data'] });
    const own = { 'data/real.db': 'row1', 'src/own.js': 'export const mine = 1;\n', [CONFIG]: fs.readFileSync(path.join(root, CONFIG), 'utf8') };
    write(root, 'data/real.db', own['data/real.db']); write(root, 'src/own.js', own['src/own.js']);
    expect(ukit(prefix, root, ['install']).status).toBe(0);
    const ok = batches(root, ['run', '--json'], env);
    expect(ok.json).toMatchObject({ verdict: 'PASS', batches: { planned: 2 }, isolation: { guarded: ['data'], changed: [] } });
    for (const [f, text] of Object.entries(own)) expect(fs.readFileSync(path.join(root, f), 'utf8'), f).toBe(text);
    write(root, 'tests/s/w.test.js', testFile('w', { body: "(await import('node:fs')).appendFileSync('data/real.db', 'x');" }));
    const bad = batches(root, ['run', '--json'], env);
    fs.rmSync(path.join(root, 'tests/s/w.test.js')); fs.rmSync(path.join(root, CONFIG));
    expect([bad.code, bad.json.verdict, bad.json.counts.failed]).toEqual([3, 'UNSAFE', 0]);
    expect(bad.json.isolation.changed.join()).toContain('data/real.db');
  }, 90_000);

  it('V5-16:208 earlier run history, stored settings and the generated copy each change what the runner does today', () => {
    const history = '.ukit/storage/test-batches/history.json';
    const plan = () => batches(root, ['plan', '--json'], env).json.batches.map((b) => b.files.map((f) => path.basename(f, '.test.js')).join(''));
    fs.rmSync(path.join(root, history), { force: true });
    settings({ batchFiles: 3 });
    expect(batches(root, ['run', '--json'], env).code).toBe(0); // this case's own history
    expect(plan()).toEqual(['abc', 'def']); // stored settings
    const h = readJson(path.join(root, history));
    h.files['tests/s/e.test.js'].failed = true;
    write(root, history, JSON.stringify(h));
    expect(plan()[0]).toBe('edf'); // earlier data: the last failure and its batch come first
    write(root, history, JSON.stringify({ ...h, schema: 99 }));
    expect(plan()).toEqual(['abc', 'def']); // data of an incompatible version is ignored, not misread
    expect(batches(root, ['run', '--json'], env).code).toBe(0);
    expect(readJson(path.join(root, history)).schema).toBe(1); // and replaced by the next run
    fs.rmSync(path.join(root, CONFIG));
    // generated copies: one runner file only, so no second copy can keep an older behaviour
    const copies = spawnSync('git', ['ls-files', '--cached', '--others', '*test-batches.mjs'], { cwd: root, encoding: 'utf8' }).stdout.trim().split('\n');
    expect(copies).toEqual([RUNNER]);
  }, 60_000);

  it('V5-16:419 more workers change the schedule while every outcome stays identical', () => {
    const one = batches(root, ['run', '--json', '--workers', '1', '--batch-files', '2'], env);
    const three = batches(root, ['run', '--json', '--workers', '3', '--batch-files', '2'], env);
    expect([one.json.batches.planned, three.json.batches.planned]).toEqual([3, 1]);
    expect([overlap(one.ops), overlap(three.ops) > 1]).toEqual([1, true]);
    expect(outcomes(three)).toEqual(outcomes(one));
    expect(Object.keys(outcomes(one))).toHaveLength(6);
    expect(three.json.counts).toEqual(one.json.counts);
  }, 60_000);

  it('V5-15:125 workers are capped to the machine budget and the concurrency used is the one measured', () => {
    const conf = path.join(root, '.ukit/storage/config.json');
    const prev = fs.readFileSync(conf, 'utf8');
    const j = JSON.parse(prev);
    fs.writeFileSync(conf, JSON.stringify({ ...j, uve: { ...(j.uve ?? {}), resourceCoordinator: true } }));
    const r = batches(root, ['run', '--json', '--workers', '64', '--batch-files', '6'], { ...env, UKIT_UVE_LEASES_DIR: path.join(base, 'leases') });
    fs.writeFileSync(conf, prev);
    expect(r.json.verdict).toBe('PASS');
    const { slots, budget } = r.json.workerLease;
    expect(slots).toBeLessThanOrEqual(budget);
    expect(budget).toBeLessThanOrEqual(os.cpus().length);
    expect(r.json.workers).toBe(slots);
    expect(overlap(r.ops)).toBeLessThanOrEqual(slots);
    if (slots > 1) expect(overlap(r.ops)).toBeGreaterThan(1);
    expect(fs.readdirSync(path.join(base, 'leases')).filter((f) => f.startsWith('lease-'))).toEqual([]); // returned afterwards
  }, 60_000);

  it('V5-16:416 one run stays inside its project, its owner slot and its operation limits', async () => {
    const slots = path.join(base, 'own');
    const e = { ...env, UKIT_UVE_SLOTS_DIR: slots, UKIT_UVE_MAX_SLOTS: '1' };
    const other = project(base, 'neighbour', { 'package.json': '{"name":"n"}', 'keep.txt': 'k' });
    const stamp = () => fs.readdirSync(other).map((f) => `${f}:${fs.statSync(path.join(other, f)).mtimeMs}`).join();
    const before = stamp();
    fs.rmSync(path.join(root, 'ops.log'), { force: true });
    const child = spawn(process.execPath, [path.join(root, RUNNER), 'run', '--json', '--workers', '2', '--timeout-ms', '60000'], { cwd: root, env: e, stdio: 'ignore' });
    const done = new Promise((resolve) => { child.on('close', resolve); });
    const slot = path.join(slots, 'slot-0.slot');
    for (let i = 0; i < 200 && !fs.statSync(slot, { throwIfNoEntry: false })?.size; i += 1) await new Promise((r) => { setTimeout(r, 50); });
    // owner limit: the slot names this runner and this project; a second run cannot start beside it
    expect(readJson(slot)).toMatchObject({ pid: child.pid, project: root });
    const second = spawnSync(process.execPath, [path.join(root, RUNNER), 'run', '--json'], { cwd: root, env: { ...e, UKIT_UVE_SLOT_TIMEOUT_MS: '300' }, encoding: 'utf8' });
    expect(JSON.parse(second.stdout)).toMatchObject({ busy: true, verdict: 'INCOMPLETE' });
    expect(await done).toBe(0);
    expect(fs.existsSync(slot)).toBe(false);
    // operation limit: no more cases at once than the two workers allowed
    const ops = fs.readFileSync(path.join(root, 'ops.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(ops.filter((o) => /#0$/.test(o.n))).toHaveLength(6);
    expect(overlap(ops)).toBeLessThanOrEqual(2);
    // project limit: nothing outside the project was touched
    expect(stamp()).toBe(before);
    expect(spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).stdout.split('\n').filter((l) => l && !/ (data|src)\//.test(l))).toEqual([]);
  }, 60_000);
});
