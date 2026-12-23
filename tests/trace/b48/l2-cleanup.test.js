// @test-size medium
// Part 2 section 10 on the shipped runner: what test files leave behind (a database connection, a server fixture, a browser,
// open descriptors) and what a cancelled, crashed, failed or killed run leaves behind. The leftovers are real processes and
// sockets started by real test files; liveness is asked from the OS and from the "database" server, never from the runner.
import fs from 'node:fs';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeContext, parseArgs, runSuite } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { CLI, makeRepo } from './l2-project.mjs';

const posix = process.platform !== 'win32';
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (fn, ms = 60_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
// a stand-in for a helper program: stays alive on its own and writes its pid
// (optionally holding a database connection or 200 open files)
const HELPER = "import fs from 'node:fs';\nimport net from 'node:net';\nconst [, , f, hold] = process.argv;\nif (hold === 'files') globalThis.fds = Array.from({ length: 200 }, () => fs.openSync('package.json', 'r'));\nelse if (hold) await new Promise((ok) => { const s = net.connect(Number(hold), '127.0.0.1', () => { s.write('pool'); ok(); }); });\nfs.writeFileSync(f, String(process.pid));\nsetInterval(() => {}, 1000);\n";
const T = (body) => `import { it, expect } from 'vitest';\nimport fs from 'node:fs';\nimport net from 'node:net';\nimport { spawn } from 'node:child_process';\nconst start = async (name, detached, hold = '') => { const f = process.cwd() + '/.home/' + name + '.pid'; const c = spawn(process.execPath, ['tools/helper.mjs', f, String(hold)], { stdio: 'ignore', detached }); c.unref(); while (!fs.existsSync(f) || !fs.readFileSync(f, 'utf8')) await new Promise((r) => setTimeout(r, 20)); };\n${body}\n`;
const files = (port) => ({
  'package.json': '{"name":"leaky","version":"1.0.0","type":"module"}\n', '.gitignore': 'node_modules\n.cache\n.ukit\n.home\n',
  'vitest.config.js': "export default { test: { include: ['tests/**/*.test.js'], cache: false, testTimeout: 120000 } };\n",
  'tools/helper.mjs': HELPER,
  'tests/a-database.test.js': T(`it('never closes its connection', async () => { const s = net.connect(${port}, '127.0.0.1'); await new Promise((r) => s.once('connect', r)); globalThis.keep = s; s.write('a-database'); await start('pool', false, ${port}); expect(1).toBe(1); });`),
  'tests/b-fixture.test.js': T("it('never stops its server fixture', async () => { await start('fixture', false); expect(1).toBe(1); });"),
  'tests/c-browser.test.js': T("it('never closes its browser', async () => { await start('browser', true); for (let i = 0; i < 8; i += 1) process.on('SIGUSR2', () => {}); expect(1).toBe(1); });"),
  'tests/d-files.test.js': T("it('never closes 200 files', async () => { globalThis.fds = Array.from({ length: 200 }, () => fs.openSync('package.json', 'r')); fs.writeFileSync('.home/fds.pid', String(process.pid)); await start('holder', false, 'files'); expect(globalThis.fds.length).toBe(200); });"),
  'tests/e-clean.test.js': T(`it('starts with nothing left over', async () => {
  expect(process.listenerCount('SIGUSR2')).toBe(0); expect(globalThis.keep).toBeUndefined(); expect(globalThis.fds).toBeUndefined();
  let up = true; try { process.kill(Number(fs.readFileSync('.home/fixture.pid', 'utf8')), 0); } catch { up = false; }
  expect(up).toBe(false);
});`),
});

describe('UVE part 2: resource leaks and cleanup', () => {
  let server; let p; let bystander; const open = new Set(); const seen = [];
  const pid = (name) => Number(fs.readFileSync(p.abs(`.home/${name}.pid`), 'utf8'));
  const r = {};
  beforeAll(async () => {
    server = net.createServer((s) => { open.add(s); s.on('data', (d) => seen.push(String(d))); s.on('error', () => {}); s.on('close', () => open.delete(s)); });
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    p = await makeRepo(files(server.address().port));
    // same program, same user, same directory as the leaked helpers, but nobody's batch started it
    bystander = spawn(process.execPath, ['tools/helper.mjs', '.home/bystander.pid'], { cwd: p.root, env: p.env, stdio: 'ignore', detached: posix });
    r.leaky = (await p.cli(['run', '--batch-files', '1'])).json;
    r.browserPid = pid('browser');
    for (const f of fs.readdirSync(p.abs('tests'))) fs.rmSync(p.abs(`tests/${f}`)); // the later runs hold one file each
  }, 300_000);
  afterAll(async () => {
    for (const x of [r.browserPid, bystander?.pid]) { try { process.kill(x, 'SIGKILL'); } catch { /* gone */ } }
    for (const s of open) s.destroy();
    await new Promise((ok) => (server ? server.close(ok) : ok()));
    p?.cleanup();
  });

  // runs one waiting test file in a fresh repo state and sends `sig` to the runner while the file runs
  const cancelled = async (sig) => {
    fs.rmSync(p.abs('.home/held.pid'), { force: true }); fs.rmSync(p.abs('.home/worker.pid'), { force: true });
    p.write('tests/held.test.js', T("it('waits', async () => { fs.writeFileSync(process.env.UKIT_TEST_TMPDIR + '/scratch', 'x'); await start('held', false); fs.writeFileSync('.home/worker.pid', String(process.pid)); await new Promise((r) => setTimeout(r, 110000)); });"));
    const c = spawn(process.execPath, [CLI, 'run', '--framework', 'vitest', '--root', p.root, '--json'], { cwd: p.root, env: { ...p.env, UKIT_UVE_SLOTS: '1', UKIT_UVE_SLOTS_DIR: p.abs('.home/slots') }, stdio: 'ignore' });
    const ended = new Promise((ok) => c.once('exit', (code, signal) => ok({ code, signal })));
    expect(await until(() => fs.existsSync(p.abs('.home/worker.pid')) && fs.readFileSync(p.abs('.home/worker.pid'), 'utf8') !== '')).toBe(true);
    const pids = [pid('held'), pid('worker')];
    expect(pids.every(alive)).toBe(true);
    c.kill(sig);
    const how = await ended;
    await until(() => !pids.some(alive), 5000);
    const left = pids.filter(alive); for (const x of left) process.kill(x, 'SIGKILL');
    fs.rmSync(p.abs('tests/held.test.js'));
    return { how, left };
  };
  const slotFiles = () => (fs.existsSync(p.abs('.home/slots')) ? fs.readdirSync(p.abs('.home/slots')).filter((f) => /^slot/.test(f)) : []);
  const scratch = () => { const runs = p.abs('.ukit/storage/test-batches/runs'); return fs.readdirSync(runs, { recursive: true }).filter((f) => /[\\/]scratch$/.test(String(f))); };

  it.skipIf(!posix)('UVE-P2:L261 a database connection a test never closed is closed before the run ends', async () => {
    expect(seen.join()).toContain('a-database'); expect(seen.join()).toContain('pool'); // both really connected
    expect(await until(() => open.size === 0, 5000)).toBe(true);
  });
  it.skipIf(!posix)('UVE-P2:L260 a server fixture a test never stopped is gone before the next batch starts', () => {
    expect(alive(pid('fixture'))).toBe(false);
    expect(r.leaky).toMatchObject({ verdict: 'PASS', counts: { passed: 5 } }); // e-clean looked while the run was going on
  });
  it.skipIf(!posix)('UVE-P2:L262 a browser started detached by a test is reported with its pid and the batch that left it', () => {
    const w = r.leaky.warnings.filter((x) => x.kind === 'live-child-processes-at-exit');
    expect(w).toHaveLength(1);
    expect(w[0].detail.join()).toMatch(new RegExp(`\\(pid ${r.browserPid}, detached\\)`));
    expect(w[0].batch).toBe(3);
  });
  it.skipIf(!posix)('UVE-P2:L264 files a test never closed, itself or through a helper, do not outlive its batch', () => { expect([pid('fds'), pid('holder')].filter(alive)).toEqual([]); });

  it.skipIf(!posix)('UVE-P2:L270 a cancelled run ends its batch, its helpers, its scratch files and its slot, for every cancelling signal', async () => {
    // the run cleans up, writes its INCOMPLETE summary and exits 2 by itself instead of dying from the signal
    for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
      const x = await cancelled(sig);
      expect({ sig, ...x }).toEqual({ sig, how: { code: 2, signal: null }, left: [] });
      expect(slotFiles()).toEqual([]);
      expect(scratch()).toEqual([]);
    }
  }, 300_000);
  it.skipIf(!posix)('UVE-P2:L270 a crashed and a failed batch leave no helper behind either, and the run says which it was', async () => {
    p.write('tests/crash.test.js', T("it('takes its runner down', async () => { await start('crash', false); process.kill(process.ppid, 'SIGKILL'); await new Promise((r) => setTimeout(r, 5000)); });"));
    p.write('tests/fail.test.js', T("it('fails', async () => { await start('fail', false); expect(1).toBe(2); });"));
    const both = (await p.cli(['run', '--batch-files', '1'])).json;
    fs.rmSync(p.abs('tests/crash.test.js')); fs.rmSync(p.abs('tests/fail.test.js'));
    expect(both.infraFailures.map((x) => x.files)).toEqual([['tests/crash.test.js']]);
    expect(both.failedIds.join()).toContain('tests/fail.test.js');
    expect(both.verdict).not.toBe('PASS');
    expect([pid('crash'), pid('fail')].filter(alive)).toEqual([]);
  }, 200_000);
  it('UVE-P2:L259 fifteen batches leave the runner with exactly the signal and exit handlers it had, and those of a test file reach no other file', async () => {
    expect(r.leaky.verdict).toBe('PASS'); // e-clean ran after the file that installed eight handlers
    for (let i = 0; i < 15; i += 1) p.write(`tests/n${i}.test.js`, T("it('ok', () => { expect(1).toBe(1); });"));
    const names = ['SIGINT', 'SIGTERM', 'SIGHUP', 'exit', 'warning']; const count = () => names.map((n) => process.listenerCount(n));
    const before = count(); let most = 0;
    const out = await runSuite(makeContext(parseArgs(['run', '--framework', 'vitest', '--batch-files', '1']), p.root), 'vitest', { slots: false, waitForMemory: async () => ({ ok: true, waitedMs: 0 }), onBatch: () => { most = Math.max(most, process.listenerCount('SIGTERM')); } });
    for (let i = 0; i < 15; i += 1) fs.rmSync(p.abs(`tests/n${i}.test.js`));
    expect(out).toMatchObject({ verdict: 'PASS', counts: { passed: 15 } });
    expect(out.batches.completed).toBe(15);
    expect(count()).toEqual(before);
    expect(most - before[1]).toBeLessThanOrEqual(4); // never one more per finished batch
  }, 300_000);
  it.skipIf(!posix)('UVE-P2:L272 a process that no batch started survives the runs, the crash and the cancellations untouched', () => {
    expect(alive(bystander.pid)).toBe(true);
    expect(JSON.stringify(r.leaky.warnings)).not.toContain(String(bystander.pid));
  });
});
