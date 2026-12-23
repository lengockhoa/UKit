// Cancellation, interruption and shared resources of real batch runs.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { project, until } from './l1-kit.js';

const H = "import fs from 'node:fs';\nimport { spawn } from 'node:child_process';\nimport { it } from 'vitest';\nconst log = (o) => fs.appendFileSync(process.env.L1_LOG, JSON.stringify({ at: Date.now(), pid: process.pid, ppid: process.ppid, ...o }) + '\\n');\n";
const SLOW = `${H}it('slow', async () => { const kid = spawn(process.execPath, ['-e', 'require("node:net").createServer().listen(0)'], { stdio: 'ignore' }); log({ t: 'slow', kid: kid.pid }); await new Promise(() => {}); }, 90000);\n`;
const QUICK = `${H}it('quick', () => { log({ t: 'quick' }); });\n`;
// Holds its resource until the other run has started too, or for four seconds if it cannot.
const SPAN = `${H}it('span', async () => { log({ t: 'start' }); const both = () => fs.readFileSync(process.env.L1_LOG, 'utf8').split('"start"').length > 2; for (let i = 0; i < 160 && !both(); i += 1) await new Promise((r) => setTimeout(r, 25)); log({ t: 'end' }); });\n`;
const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const parsed = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.json')).map((f) => [f, JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))]) : []);
const slots = (p) => { const d = path.join(p.home, '.ukit', 'uve', 'slots'); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => /\.(lease|ticket|res|slot)$|^(slot|ticket|res)-/.test(f)) : []; };
const env = { UKIT_UVE_MAX_SLOTS: '1' };

describe.skipIf(process.platform === 'win32')('UVE cancellation and interruption', () => {
  let p; const log = (n) => path.join(p.home, n); const out = {};
  beforeAll(async () => {
    p = await project({ 'tests/b-slow.test.js': QUICK });
    out.before = (await p.json(['run'], { L1_LOG: log('0'), ...env })).body;
    p.write('tests/b-slow.test.js', SLOW); p.write('tests/a-quick.test.js', QUICK); // a new file runs before a changed one
    const one = p.start(['run', '--isolated', '--batch-files', '1'], { L1_LOG: log('1'), ...env });
    out.slow = await until(() => lines(log('1')).find((l) => l.t === 'slow'));
    one.child.kill('SIGINT'); out.cancelled = await one.done;
    out.after = { alive: [out.slow.pid, out.slow.ppid, out.slow.kid].filter(alive), slots: slots(p), snaps: p.snapshots() };
    // The supervisor itself is killed: nothing of it can run any cleanup.
    const two = p.start(['run', '--batch-files', '1'], { L1_LOG: log('2'), ...env });
    out.slow2 = await until(() => lines(log('2')).find((l) => l.t === 'slow'));
    two.child.kill('SIGKILL'); await two.done;
    out.stale = slots(p);
    p.write('tests/b-slow.test.js', QUICK);
    out.recovered = (await p.json(['run'], { L1_LOG: log('3'), ...env })).body;
    for (const pid of [out.slow2.ppid, out.slow2.pid, out.slow2.kid]) { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } }
  }, 120_000);
  afterAll(() => p?.cleanup());

  it('UVE:276 a cancelled run leaves no subprocess and no corrupted metadata', () => {
    expect(out.after).toEqual({ alive: [], slots: [], snaps: [] });
    expect(out.cancelled.body).toMatchObject({ verdict: 'INCOMPLETE', cancelled: { signal: 'SIGINT', completedBatches: [1] } });
    expect(parsed(p.storage).length).toBeGreaterThan(5); // JSON.parse throws on a torn file
  });
  it('UVE:277 a cancelled or killed run shuts down with its finished work kept and the next run recovers', () => {
    expect(out.cancelled.status).toBe(2);
    expect(out.cancelled.body.batchDetail.map((b) => b.receipt.status)).toEqual(['ok', 'cancelled']);
    expect(out.stale.length).toBeGreaterThan(0); // the killed supervisor really left its lease behind
    expect(out.recovered).toMatchObject({ verdict: 'PASS', counts: { passed: 2 } });
    expect(slots(p)).toEqual([]);
  });
});

describe('UVE shared resources between runs', () => {
  const P = []; let shared; let apart;
  const both = async (names, tag) => {
    const log = path.join(P[0].home, tag); const dir = path.join(P[0].home, `slots-${tag}`);
    P.forEach((p, i) => p.config({ exclusiveResources: [names[i]] }));
    const runs = P.map((p) => p.start(['run'], { L1_LOG: log, UKIT_UVE_SLOTS_DIR: dir, UKIT_UVE_MAX_SLOTS: '2' }));
    const done = await Promise.all(runs.map((r) => r.done));
    return { verdicts: done.map((d) => d.body.verdict), order: lines(log).sort((a, b) => a.at - b.at).map((l) => l.t) };
  };
  beforeAll(async () => {
    for (let i = 0; i < 2; i += 1) P.push(await project({ 'tests/s.test.js': SPAN }, { index: false }));
    shared = await both(['port:5432', 'port:5432'], 'shared');
    apart = await both(['port:5432', 'db:app_test'], 'apart');
  }, 120_000);
  afterAll(() => P.forEach((p) => p.cleanup()));

  it('UVE:273 a declared port, database, device or file is held by one run at a time across projects', () => {
    expect(shared).toEqual({ verdicts: ['PASS', 'PASS'], order: ['start', 'end', 'start', 'end'] });
  });
  it('UVE:272 only runs that need the same exclusive resource are kept apart', () => {
    expect(apart.verdicts).toEqual(['PASS', 'PASS']);
    expect(apart.order).toEqual(['start', 'start', 'end', 'end']);
    expect(shared.order).not.toEqual(apart.order);
  });
  it('UVE:272 files of one parallel batch that need the same exclusive resource run one after the other', async () => {
    const p = await project({ 'tests/db/a.test.js': SPAN, 'tests/db/b.test.js': SPAN }, { index: false }); P.push(p);
    const order = async (tag, exclusiveResources) => {
      p.config({ workers: 2, exclusiveResources });
      const { body } = await p.json(['run'], { L1_LOG: path.join(p.home, tag) });
      expect([body.verdict, body.batchDetail.length]).toEqual(['PASS', 1]);
      return lines(path.join(p.home, tag)).map((l) => l.t);
    };
    expect(await order('free', { 'port:5432': ['tests/db/a'], 'port:5433': ['tests/db/b'] })).toEqual(['start', 'start', 'end', 'end']);
    expect(await order('same', { 'port:5432': ['tests/db/'] })).toEqual(['start', 'end', 'start', 'end']);
  }, 60_000);
});
