// @test-size large
// Liveness, crash classes, thin adapters and flow control of the worker protocol, with real processes.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { project } from './l1-kit.js';
import { ADAPTERS, makeContext, parseArgs, runBatch } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { encodeFrame, makeRequest, streamResponse } from '../../../template_project/.claude/ukit/index/uve-worker-protocol.mjs';
import { receiptIds } from '../../helpers/uveBatchWorker.js';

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
    // The heartbeat is the runner's per-file limit: a worker reports each test file as it starts and ends.
    const event = "const event=(event,file)=>fs.appendFileSync(process.env.UKIT_BATCH_EVENTS,JSON.stringify({event,file,at:Date.now()})+'\\n');";
    const silent = await run(js(`${event}event('file-start','${FILE}');setInterval(()=>{},1000)`), { fileTimeoutMs: 1500 });
    expect(silent).toMatchObject({ complete: false, failureKind: 'file-timeout', receipt: { status: 'timeout', resourcesReleasable: true } });
    expect(silent.durationMs).toBeLessThan(20_000);
    const busy = await run(js(`${event}let i=0;const t=setInterval(()=>{event('file-start','f'+i);event('file-end','f'+i);if(++i===20){clearInterval(t);fs.writeFileSync(report,${JSON.stringify(REPORT)});}},200)`), { fileTimeoutMs: 1500 });
    expect(busy.receipt.status).toBe('ok');
    expect(busy.durationMs).toBeGreaterThan(3000); // longer than the limit, and left alone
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
  it('UVE:618 a worker of another protocol is refused before it starts, and a malformed request never gets an ok receipt', async () => {
    const marker = path.join(p.home, 'started');
    const start = js(`fs.writeFileSync(${JSON.stringify(marker)},'x');fs.writeFileSync(report,${JSON.stringify(REPORT)})`);
    expect(await run({ ...start, protocols: [2] })).toMatchObject({ complete: false, failureKind: 'protocol-mismatch' });
    expect(fs.existsSync(marker)).toBe(false);
    const odd = await run(start, { timeoutMs: 30_000.5 });
    expect(odd.receipt).toMatchObject({ status: 'infra-failure', unrepresentable: true, error: expect.stringMatching(/^invalid request: timeoutMs/) });
    expect((await run(start)).receipt.status).toBe('ok');
    expect(fs.existsSync(marker)).toBe(true);
  }, 60_000);
  it('UVE:618 backpressure: a consumer slower than the worker gets every result in order from a bounded buffer', () => {
    const req = makeRequest({ adapter: 'vitest', tests: [FILE] }); const file = path.join(p.home, 'control.jsonl'); const pad = 'x'.repeat(200);
    for (let c = 0; c < 40; c += 1) fs.appendFileSync(file, encodeFrame({ ...receiptIds(req), type: 'chunk', seq: c, results: Array.from({ length: 500 }, (_, k) => ({ id: `${pad}${c * 500 + k}`, outcome: 'passed' })) }));
    fs.appendFileSync(file, encodeFrame({ ...receiptIds(req), type: 'final', status: 'ok', chunks: 40, executed: [FILE] }));
    let next = 0; let calls = 0;
    const r = streamResponse(req, file, (rs) => {
      calls += 1; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
      for (const x of rs) { if (!x.id.endsWith(`x${next}`)) throw new Error(`out of order at ${next}`); next += 1; }
    });
    expect(r).toMatchObject({ status: 'ok', resultCount: 20_000 });
    expect([next, calls]).toEqual([20_000, 40]);
    expect(r).not.toHaveProperty('results');
    expect(r.peakBufferedBytes * 10).toBeLessThan(fs.statSync(file).size);
  }, 60_000);
});
