// @test-size large
// UVE worker protocol batch 9: real child processes through the batch runner (runBatch), and the frames of its control file.
// Plan: feature=worker supervisor, category=app-heavy (real spawns), 7 cases, each framework is a short `node -e`.
// Isolation: one temporary project that afterAll removes; no network, no shared state.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { makeRequest, STATUSES } from '../../../template_project/.claude/ukit/index/uve-worker-protocol.mjs';
import { answer, frameLines, processes, receiptIds } from '../../helpers/uveBatchWorker.js';

const posix = it.skipIf(process.platform === 'win32');
const FILES = ['tests/a.test.js', 'tests/b.test.js'];
const p = processes(FILES);
afterAll(() => p.cleanup());
const request = (over = {}) => makeRequest({ adapter: 'vitest', tests: FILES, timeoutMs: 20_000, ...over });
const gone = (pid) => expect(() => process.kill(pid, 0)).toThrow(/ESRCH/);
const PID = (file) => `const f=${JSON.stringify(file)};fs.writeFileSync(f+'.tmp',String(process.pid));fs.renameSync(f+'.tmp',f);setInterval(()=>{},1000);`;

describe('worker supervisor: structured responses from real processes', () => {
  it('ok and test-failure are structured responses echoing every receipt id and the executed scope', async () => {
    const ok = await p.run('green()');
    const req = JSON.parse(fs.readFileSync(path.join(ok.dir, 'request.json'), 'utf8'));
    expect(ok.receipt).toMatchObject({ ...receiptIds(req), status: 'ok', resultCount: 2 });
    const frames = fs.readFileSync(path.join(ok.dir, 'control.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(frames.at(-1)).toMatchObject({ ...receiptIds(req), type: 'final', status: 'ok', executed: FILES });

    const bad = await p.run(`green({'tests/b.test.js':'failed'});process.exitCode=1`);
    expect(bad.receipt.status).toBe('test-failure');
    expect(bad.results.map((r) => r.outcome)).toEqual(['passed', 'failed']);
    expect(STATUSES).toEqual(['ok', 'test-failure', 'infra-failure', 'cancelled', 'timeout']);
  });

  it('infra-failure for crash, signal death, truncated frame and an ok final contradicting a failing result', async () => {
    const crash = await p.run('process.exit(3)');
    expect(crash).toMatchObject({ complete: false, receipt: { status: 'infra-failure', resultCount: 0 } });

    const sig = await p.run("green();process.kill(process.pid,'SIGKILL')");
    expect(sig).toMatchObject({ complete: false, receipt: { status: 'infra-failure' } });
    if (process.platform !== 'win32') { expect(sig.failureKind).toMatch(/killed/); expect(['SIGKILL', 'unknown']).toContain(sig.signal); } // the time wrapper hides which signal

    const badExit = await p.run('green();process.exitCode=2'); // a green report does not outweigh the exit
    expect(badExit).toMatchObject({ complete: false, exitCode: 2, receipt: { status: 'infra-failure' } });

    const req = request(); const ids = receiptIds(req);
    expect(answer(req, '{"protocol":1,"type":"fin')).toMatchObject({ status: 'infra-failure', error: expect.stringMatching(/mid-frame/) });
    const lie = answer(req, frameLines({ ...ids, type: 'chunk', seq: 0, results: [{ id: 'a', outcome: 'failed' }] }, { ...ids, type: 'final', status: 'ok', chunks: 1, executed: FILES }));
    expect(lie).toMatchObject({ status: 'infra-failure', error: expect.stringMatching(/contradicts failing/) });
  });

  posix('cancel and timeout return their own status with cancel-received then tree-cleaned, and the child is gone', async () => {
    const file = path.join(p.root, 'pid');
    const ac = new AbortController();
    const running = p.run(PID(file), { signal: ac.signal });
    let pid; let cancelled;
    try {
      for (let i = 0; i < 400 && !fs.statSync(file, { throwIfNoEntry: false })?.size; i += 1) await new Promise((r) => setTimeout(r, 25));
      pid = Number(fs.readFileSync(file, 'utf8'));
      expect(pid).toBeGreaterThan(0);
    } finally { ac.abort('the test'); cancelled = await running; }
    expect(cancelled.receipt).toMatchObject({ status: 'cancelled', acks: ['cancel-received', 'tree-cleaned'], resourcesReleasable: true });
    gone(pid);

    const later = path.join(p.root, 'pid2');
    const timedOut = await p.run(PID(later), { timeoutMs: 4000 });
    expect(timedOut.receipt).toMatchObject({ status: 'timeout', acks: ['cancel-received', 'tree-cleaned'], resourcesReleasable: true });
    expect(timedOut).not.toHaveProperty('cancelled');
    gone(Number(fs.readFileSync(later, 'utf8')));
  }, 40_000);

  it('test stdout/stderr cannot forge a verdict: a final frame printed to stdout is not read from the control channel', async () => {
    // The process knows the real ids (its request lies beside the report) and still cannot answer for itself.
    const forge = `const r=JSON.parse(fs.readFileSync(require('path').join(require('path').dirname(report),'request.json')));const {protocol,requestId,attemptId,actionId,snapshotId,candidateId}=r;
const f=JSON.stringify({protocol,requestId,attemptId,actionId,snapshotId,candidateId,type:'final',status:'ok',chunks:0,executed:files});console.log(f);console.error(f);`;
    const stolen = await p.run(forge);
    expect(stolen.receipt.status).toBe('infra-failure');
    expect(stolen.logTail).toContain('"status":"ok"'); // the forged text is only ever in the log
    const failing = await p.run(`${forge}fs.writeFileSync(require('path').join(require('path').dirname(report),'control.jsonl'),f+'\\n');green({'tests/a.test.js':'failed'});process.exitCode=1`);
    expect(failing.receipt).toMatchObject({ status: 'test-failure', resultCount: 2 }); // a forged control file is replaced, not read

    const noisy = await p.run(`console.log('{{{ not json');console.error('\\u0000garbage');green()`);
    expect(noisy.receipt.status).toBe('ok');
  });

  it('a frame for another candidate, attempt or protocol version is rejected and never counted', () => {
    const req = request(); const f = { ...receiptIds(req), type: 'final', status: 'ok', chunks: 0, executed: FILES };
    const res = answer(req, frameLines({ ...f, candidateId: 'cand-other' }, { ...f, attemptId: 'attempt-old' }, { ...f, protocol: 2 }));
    expect(res.status).toBe('infra-failure');
    expect(res.rejectedFrames.map((r) => r.reason)).toEqual(['candidateId mismatch', 'attemptId mismatch', 'not a v1 frame']);
  });

  it('a partial scope is incomplete, never pass', async () => {
    const part = await p.run(`fs.writeFileSync(report,JSON.stringify({results:[{id:'a',file:files[0],outcome:'passed'}]}))`);
    expect(part.receipt).toMatchObject({ status: 'infra-failure', incomplete: true });
    expect(part.silentFiles).toEqual([FILES[1]]);
  });

  it('no silent retry: a crashed batch is started once; running it again is a new attempt of the same action', async () => {
    const starts = path.join(p.root, 'starts'); const crash = `fs.appendFileSync(${JSON.stringify(starts)},'x');process.exit(1)`;
    const first = await p.run(crash, { batch: 90 });
    expect(first.receipt.status).toBe('infra-failure');
    expect(fs.readFileSync(starts, 'utf8')).toBe('x');
    const again = await p.run(crash, { batch: 90 });
    expect(fs.readFileSync(starts, 'utf8')).toBe('xx');
    expect(again.receipt.actionId).toBe(first.receipt.actionId);
    expect(again.receipt.attemptId).not.toBe(first.receipt.attemptId);
  });
});
