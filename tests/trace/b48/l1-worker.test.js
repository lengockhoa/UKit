// @test-size large
// Liveness, crash classes, thin adapters and flow control of the worker protocol, with real processes.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { project } from './l1-kit.js';
import { ADAPTERS, makeContext, parseArgs, runBatch } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { executeRequest, makeRequest } from '../../../template_project/.claude/ukit/index/uve-worker-protocol.mjs';

const posix = it.skipIf(process.platform === 'win32');
const FILE = 'tests/a.test.js';
const REPORT = JSON.stringify({ results: [{ id: `${FILE} > a`, file: FILE, outcome: 'passed' }] });
let p; let n = 0;
beforeAll(async () => { p = await project({ [FILE]: "import { it } from 'vitest';\nit('a', () => {});\n" }, { index: false }); });
afterAll(() => p?.cleanup());

const ctx = (o = {}) => ({ ...makeContext(parseArgs(['run', '--framework', 'vitest']), p.root), ...o });
// The whole adapter a new framework needs: a command line and a report reader.
const adapter = (cmd, args) => ({
  name: 'vitest',
  batchCommand: (_c, _files, report) => ({ cmd, args: args(report), env: {} }),
  parseReport: (_c, _files, report) => { try { return { ok: true, fileErrors: [], ...JSON.parse(fs.readFileSync(report, 'utf8')) }; } catch (e) { return { ok: false, error: `no report: ${e.message}`, results: [], fileErrors: [] }; } },
});
const js = (body) => adapter(process.execPath, (report) => ['-e', `const fs=require('fs');const report=${JSON.stringify(report)};${body}`]);
const run = (a, o) => runBatch(ctx(o), a, { index: (n += 1), files: [FILE], cases: 1 });

// A worker that speaks frames itself; `emit` appends one frame to the control channel.
const speak = (body, over = {}) => {
  const req = makeRequest({ adapter: 'vitest', tests: [FILE], timeoutMs: 30_000, ...over });
  const { protocol, requestId, attemptId, actionId, snapshotId, candidateId } = req;
  const src = `const fs=require('fs');const ids=${JSON.stringify({ protocol, requestId, attemptId, actionId, snapshotId, candidateId })};const emit=(f)=>fs.appendFileSync(process.env.UKIT_UVE_CONTROL,JSON.stringify({...ids,...f})+'\\n');${body}`;
  const dir = path.join(p.home, `w${n += 1}`);
  return { dir, go: (opts = {}) => executeRequest(req, { dir, worker: { cmd: process.execPath, args: ['-e', src] }, ...opts }) };
};
const FINAL = (chunks) => `emit({type:'final',status:'ok',chunks:${chunks},executed:['${FILE}']});`;

describe('UVE worker liveness and failure classes', () => {
  posix('UVE:607 a dead batch process is noticed when it dies and a hung one at its deadline', async () => {
    const dead = await run(js("process.kill(process.pid,'SIGKILL')"), { timeoutMs: 600_000 });
    expect(dead.receipt.status).toBe('infra-failure');
    expect(dead.durationMs).toBeLessThan(20_000);
    const hung = await run(js('setInterval(()=>{},1000)'), { timeoutMs: 1500 });
    expect(hung.receipt.status).toBe('timeout');
    expect(hung.durationMs).toBeGreaterThanOrEqual(1400);
    expect(hung.durationMs).toBeLessThan(20_000);
  }, 60_000);
  posix('UVE:607 a requested heartbeat stops a silent worker and leaves one that reports progress alone', async () => {
    const silent = await speak(`setTimeout(()=>{${FINAL(0)}},20000)`, { heartbeatMs: 1500 }).go();
    expect(silent).toMatchObject({ status: 'infra-failure', error: 'no heartbeat for 1500 ms', resourcesReleasable: true });
    const busy = await speak(`let i=0;const t=setInterval(()=>{emit({type:'progress'});if(++i===20){clearInterval(t);${FINAL(0)}}},200)`, { heartbeatMs: 1500 }).go();
    expect(busy.status).toBe('ok'); // 4 s of work, longer than the heartbeat window
  }, 60_000);
  posix('UVE:608 a crash, a broken pipe, a missing report and a truncated report are infrastructure failures, never results', async () => {
    const cases = {
      crash: js('process.exit(3)'),
      pipe: adapter('/bin/sh', () => ['-c', 'kill -PIPE $$']),
      missing: js(''),
      truncated: js(`fs.writeFileSync(report, ${JSON.stringify(REPORT.slice(0, -6))})`),
    };
    for (const [name, a] of Object.entries(cases)) {
      const r = await run(a);
      expect([name, r.complete, r.receipt.status, r.results]).toEqual([name, false, 'infra-failure', []]);
      expect(r.error, name).toBeTruthy();
    }
    const late = await run(js(`fs.writeFileSync(report, ${JSON.stringify(REPORT)});process.exit(3)`));
    expect(late).toMatchObject({ complete: false, failureKind: 'runner-crash', receipt: { status: 'infra-failure' } }); // green report, then a crash
    const other = await run({ ...cases.missing, protocols: [2] });
    expect(other).toMatchObject({ complete: false, failureKind: 'protocol-mismatch' });
  }, 60_000);
  it('UVE:616 an adapter is a command and a report reader; execution, receipts and verdict rules come from the runner', async () => {
    const good = await run(js(`fs.writeFileSync(report, ${JSON.stringify(REPORT)})`));
    expect(good).toMatchObject({ complete: true, receipt: { status: 'ok', resultCount: 1 } });
    for (const [name, a] of Object.entries(ADAPTERS)) {
      const before = fs.readdirSync(p.home).sort();
      const cmd = a.batchCommand({ ...ctx(), tmpDir: p.home }, [FILE], path.join(p.home, 'none.json'));
      expect(Object.keys(cmd).filter((k) => !['cmd', 'args', 'env'].includes(k)), name).toEqual([]); // described, not executed
      expect([typeof cmd.cmd, Array.isArray(cmd.args)], name).toEqual(['string', true]);
      expect(fs.readdirSync(p.home).sort(), name).toEqual(before);
      expect(a.parseReport(ctx(), [FILE], path.join(p.home, 'none.json')), name).toMatchObject({ ok: false, results: [] });
    }
  }, 60_000);
  it('UVE:618 a malformed request is refused before any worker starts', async () => {
    const marker = path.join(p.home, 'started');
    const start = `fs.writeFileSync(${JSON.stringify(marker)},'x');${FINAL(0)}`;
    for (const bad of [{ tests: 'a' }, { timeoutMs: -1 }, { requestId: '' }]) {
      expect(await speak(start, bad).go()).toMatchObject({ status: 'infra-failure', error: expect.stringMatching(/^invalid request/) });
    }
    expect(fs.existsSync(marker)).toBe(false);
    expect((await speak(start).go()).status).toBe('ok');
    expect(fs.existsSync(marker)).toBe(true);
  }, 60_000);
  it('UVE:618 backpressure: a consumer slower than the worker gets every result in order from a bounded buffer', async () => {
    const w = speak(`const pad='x'.repeat(200);for(let c=0;c<40;c++)emit({type:'chunk',seq:c,results:Array.from({length:500},(_,i)=>({id:pad+(c*500+i),outcome:'passed'}))});${FINAL(40)}`);
    let next = 0; let calls = 0;
    const r = await w.go({ onResults: (rs) => {
      calls += 1; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
      for (const x of rs) { if (!x.id.endsWith(`x${next}`)) throw new Error(`out of order at ${next}`); next += 1; }
    } });
    expect(r).toMatchObject({ status: 'ok', resultCount: 20_000 });
    expect([next, calls]).toEqual([20_000, 40]);
    expect(r).not.toHaveProperty('results');
    expect(r.peakBufferedBytes * 10).toBeLessThan(fs.statSync(path.join(w.dir, 'control.jsonl')).size);
  }, 60_000);
});
