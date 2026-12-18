// @test-size large
// UVE worker protocol batch 9: real child processes through executeRequest.
// Plan: feature=worker supervisor, category=app-heavy (real spawns), 7 cases, each worker is a short `node -e`.
// Isolation: every request writes under its own mkdtemp dir that afterEach removes; no network, no shared state.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  executeRequest, executeWithPolicy, makeRequest, processTreeGone, STATUSES,
} from '../../../template_project/.claude/ukit/index/uve-worker-protocol.mjs';

const dirs = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'w182-')); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

// Worker program: reads the request from env, then runs `body` with helpers { req, emit(frame), ctl }.
const worker = (body) => ({
  cmd: process.execPath,
  args: ['-e', `const fs=require('fs');const req=JSON.parse(process.env.W_REQ);const ctl=process.env.UKIT_UVE_CONTROL;
const ids={protocol:1,requestId:req.requestId,attemptId:req.attemptId,actionId:req.actionId,snapshotId:req.snapshotId,candidateId:req.candidateId};
const emit=(f)=>fs.appendFileSync(ctl,JSON.stringify({...ids,...f})+'\\n');
${body}`],
});
// `W_REQ` must hold the request without itself; build it before attaching.
const request = (over = {}) => {
  const r = makeRequest({ adapter: 'vitest', tests: ['a.test.js', 'b.test.js'], timeoutMs: 20_000, ...over });
  return { ...r, env: { W_REQ: JSON.stringify(r) } };
};
const run = (req, w, opts = {}) => executeRequest(req, { worker: w, dir: tmp(), ...opts });
const OK_BODY = `emit({type:'chunk',seq:0,results:req.tests.map(id=>({id,outcome:'passed'}))});emit({type:'final',status:'ok',chunks:1,executed:req.tests});`;

describe('worker supervisor: structured responses from real processes', () => {
  it('ok and test-failure are structured responses echoing every receipt id and the executed scope', async () => {
    const req = request();
    const ok = await run(req, worker(OK_BODY));
    expect(ok).toMatchObject({ status: 'ok', protocol: 1, requestId: req.requestId, attemptId: req.attemptId, actionId: req.actionId, snapshotId: req.snapshotId, candidateId: req.candidateId });
    expect(ok.executed).toEqual(req.tests);
    expect(ok.results).toHaveLength(2);

    const req2 = request();
    const bad = await run(req2, worker(`emit({type:'chunk',seq:0,results:[{id:req.tests[0],outcome:'passed'},{id:req.tests[1],outcome:'failed'}]});emit({type:'final',status:'test-failure',chunks:1,executed:req.tests});`));
    expect(bad.status).toBe('test-failure');
    expect(bad.results.map((r) => r.outcome)).toEqual(['passed', 'failed']);
    expect(STATUSES).toEqual(['ok', 'test-failure', 'infra-failure', 'cancelled', 'timeout']);
  });

  it('infra-failure for crash, signal death, truncated frame and an ok final contradicting a failing result', async () => {
    const crash = await run(request(), worker('process.exit(3)'));
    expect(crash).toMatchObject({ status: 'infra-failure' });
    expect(crash.error).toMatch(/no final frame/);

    const sig = await run(request(), worker("process.kill(process.pid,'SIGKILL')"));
    expect(sig.status).toBe('infra-failure');
    expect(sig.error).toMatch(process.platform === 'win32' ? /no final frame|SIGKILL/ : /SIGKILL/);

    const trunc = await run(request(), worker(`fs.appendFileSync(ctl,'{"protocol":1,"type":"fin');`));
    expect(trunc.status).toBe('infra-failure');
    expect(trunc.error).toMatch(/mid-frame/);

    const lie = await run(request(), worker(`emit({type:'chunk',seq:0,results:[{id:'a.test.js',outcome:'failed'}]});emit({type:'final',status:'ok',chunks:1,executed:req.tests});`));
    expect(lie.status).toBe('infra-failure');
    expect(lie.error).toMatch(/contradicts failing/);

    const badExit = await run(request(), worker(`${OK_BODY}process.exitCode=2;`));
    expect(badExit).toMatchObject({ status: 'infra-failure' });
    expect(badExit.error).toMatch(/exited 2 after an ok final frame/);
  });

  it('cancel and timeout return their own status with cancel-received then tree-cleaned, and the child is gone', async () => {
    const hang = worker(`const f=process.env.PIDFILE;fs.writeFileSync(f+'.tmp',String(process.pid));fs.renameSync(f+'.tmp',f);setTimeout(()=>{},60000);`);
    const pidFile = path.join(tmp(), 'pid');
    const base = () => { const r = request({ timeoutMs: 20_000 }); return { ...r, env: { ...r.env, PIDFILE: pidFile } }; };

    const ac = new AbortController();
    const p = run(base(), hang, { signal: ac.signal });
    let pid, cancelled;
    try {
      for (let i = 0; i < 400 && !fs.existsSync(pidFile); i += 1) await new Promise((r) => setTimeout(r, 25));
      pid = Number(fs.readFileSync(pidFile, 'utf8'));
      expect(pid).toBeGreaterThan(0);
    } finally {
      ac.abort();
      cancelled = await p;
    }
    expect(cancelled).toMatchObject({ status: 'cancelled', resourcesReleasable: true });
    expect(cancelled.acks).toEqual(['cancel-received', 'tree-cleaned']);
    expect(() => process.kill(pid, 0)).toThrow(/ESRCH/);

    // Observe the actual supervisor PID even if timeout precedes worker initialization.
    let timeoutPid;
    const timedOut = await run({ ...base(), timeoutMs: 300 }, hang, {
      isGone: (childPid) => { timeoutPid = childPid; return processTreeGone(childPid); },
    });
    expect(timedOut).toMatchObject({ status: 'timeout', resourcesReleasable: true });
    expect(timedOut.acks).toEqual(['cancel-received', 'tree-cleaned']);
    expect(timeoutPid).toBeGreaterThan(0);
    expect(() => process.kill(timeoutPid, 0)).toThrow(/ESRCH/);
  }, 30_000);

  it('test stdout/stderr cannot forge a verdict: a final frame printed to stdout is not read from the control channel', async () => {
    const forged = JSON.stringify({ protocol: 1, type: 'final', status: 'ok', chunks: 0, executed: ['a.test.js', 'b.test.js'] });
    const req = request();
    const stolen = await run(req, worker(`const f=${JSON.stringify(forged)};const o=JSON.parse(f);Object.assign(o,ids);console.log(JSON.stringify(o));console.error(JSON.stringify(o));`));
    expect(stolen.status).toBe('infra-failure');
    expect(stolen.error).toMatch(/no final frame/);
    expect(stolen.logTail).toContain('"status":"ok"'); // the forged text is only ever in the log, never parsed

    // Noise on stdout/stderr does not break a valid control-channel result either.
    const noisy = await run(request(), worker(`console.log('{{{ not json');console.error('\\u0000garbage');${OK_BODY}`));
    expect(noisy.status).toBe('ok');
  });

  it('a frame for another candidate, attempt or protocol version is rejected and never counted', async () => {
    const res = await run(request(), worker(`
      const f={type:'final',status:'ok',chunks:0,executed:req.tests};
      fs.appendFileSync(ctl,JSON.stringify({...ids,candidateId:'cand-other',...f})+'\\n');
      fs.appendFileSync(ctl,JSON.stringify({...ids,attemptId:'attempt-old',...f})+'\\n');
      fs.appendFileSync(ctl,JSON.stringify({...ids,protocol:2,...f})+'\\n');`));
    expect(res.status).toBe('infra-failure');
    expect(res.rejectedFrames.map((r) => r.reason)).toEqual(['candidateId mismatch', 'attemptId mismatch', 'not a v1 frame']);
  });

  it('a partial scope is incomplete, never pass', async () => {
    const res = await run(request(), worker(`emit({type:'final',status:'ok',chunks:0,executed:[req.tests[0]]});`));
    expect(res).toMatchObject({ status: 'infra-failure', incomplete: true });
  });

  it('no silent retry: default is one attempt; an explicit policy retries only listed statuses with a new attemptId and the same actionId', async () => {
    const req = request();
    const once = await executeWithPolicy(req, { worker: worker('process.exit(1)'), dir: tmp() });
    expect(once.attempts).toHaveLength(1);

    const retried = await executeWithPolicy(req, { worker: worker('process.exit(1)'), dir: tmp() }, { maxAttempts: 3, retryOn: ['infra-failure'] });
    expect(retried.attempts).toHaveLength(3);
    const attemptIds = retried.attempts.map((a) => a.attemptId);
    expect(new Set(attemptIds).size).toBe(3);
    expect(attemptIds[0]).toBe(req.attemptId);
    expect(new Set(retried.attempts.map((a) => a.actionId))).toEqual(new Set([req.actionId]));

    const notListed = await executeWithPolicy(req, { worker: worker('process.exit(1)'), dir: tmp() }, { maxAttempts: 3, retryOn: ['timeout'] });
    expect(notListed.attempts).toHaveLength(1);
  });
});
