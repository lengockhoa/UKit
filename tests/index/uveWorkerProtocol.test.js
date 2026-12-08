import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const P = await import('../../template_project/.claude/ukit/index/uve-worker-protocol.mjs');
const H = await import('../../template_project/.claude/ukit/index/uve-worker-hygiene.mjs');
const A = await import('../../template_project/.claude/ukit/index/test-batches-adapters.mjs');
const B = await import('../../template_project/.claude/ukit/index/test-batches.mjs');

let tmp; let workerFile;
// Fixture worker: behaviour chosen by MODE; speaks frames only through the control file.
const WORKER = String.raw`
const fs = require('fs');
const ctl = process.env.UKIT_UVE_CONTROL; const mode = process.env.MODE;
const ids = { protocol: 1, requestId: process.env.REQ, attemptId: process.env.ATT, actionId: process.env.ACT, snapshotId: process.env.SNAP, candidateId: process.env.CAND };
const EX = (process.env.TESTS || '').split(',').filter(Boolean).slice(0, process.env.PARTIAL ? 0 : 9999);
const w = (o) => fs.appendFileSync(ctl, JSON.stringify(o) + '\n');
const res = [{ id: 'a', outcome: 'passed' }];
if (mode === 'ok') { w({ ...ids, type: 'chunk', seq: 0, results: res }); w({ ...ids, type: 'final', status: 'ok', chunks: 1, executed: EX }); }
else if (mode === 'fail') { w({ ...ids, type: 'chunk', seq: 0, results: [{ id: 'a', outcome: 'failed' }] }); w({ ...ids, type: 'final', status: 'test-failure', chunks: 1, executed: EX }); }
else if (mode === 'malformed') { fs.appendFileSync(ctl, '{not json\n'); w({ ...ids, type: 'chunk', seq: 0, results: res }); w({ ...ids, type: 'final', status: 'ok', chunks: 1, executed: EX }); }
else if (mode === 'oversize') { fs.appendFileSync(ctl, JSON.stringify({ ...ids, type: 'progress', pad: 'x'.repeat(300000) }) + '\n'); w({ ...ids, type: 'chunk', seq: 0, results: res }); w({ ...ids, type: 'final', status: 'ok', chunks: 1, executed: EX }); }
else if (mode === 'wrong-candidate') { w({ ...ids, candidateId: 'other', type: 'chunk', seq: 0, results: res }); w({ ...ids, candidateId: 'other', type: 'final', status: 'ok', chunks: 1, executed: EX }); }
else if (mode === 'crash') { w({ ...ids, type: 'chunk', seq: 0, results: res }); process.kill(process.pid, 'SIGKILL'); }
else if (mode === 'exit-no-final') { w({ ...ids, type: 'chunk', seq: 0, results: res }); }
else if (mode === 'half-frame') { fs.appendFileSync(ctl, '{"protocol":1,"type":"final","status":"ok"'); }
else if (mode === 'hang') { const sp = process.ppid; const pp = Number(process.env.UKIT_WATCH_PID) || sp; const tick = () => { if (process.ppid !== sp) process.exit(0); try { process.kill(pp, 0); } catch { process.exit(0); } setTimeout(tick, 500); }; tick(); }
else if (mode === 'imitate') { console.log(JSON.stringify({ ...ids, type: 'final', status: 'ok', chunks: 0 })); console.error(JSON.stringify({ ...ids, type: 'final', status: 'ok', chunks: 0 })); }
else if (mode === 'ok-then-exit1') { w({ ...ids, type: 'chunk', seq: 0, results: res }); w({ ...ids, type: 'final', status: 'ok', chunks: 1, executed: EX }); process.exit(1); }
else if (mode === 'ok-with-failing') { w({ ...ids, type: 'chunk', seq: 0, results: [{ id: 'a', outcome: 'failed' }] }); w({ ...ids, type: 'final', status: 'ok', chunks: 1, executed: EX }); }
else if (mode === 'late-attempt') { w({ ...ids, attemptId: 'old-attempt', type: 'chunk', seq: 0, results: res }); w({ ...ids, attemptId: 'old-attempt', type: 'final', status: 'ok', chunks: 1, executed: EX }); }
else if (mode === 'wrong-snapshot') { w({ ...ids, snapshotId: 'snap-other', type: 'final', status: 'ok', chunks: 0, executed: EX }); }
else if (mode === 'wrong-action') { w({ ...ids, actionId: 'act-other', type: 'final', status: 'ok', chunks: 0, executed: EX }); }
else if (mode === 'partial') { w({ ...ids, type: 'chunk', seq: 0, results: res }); w({ ...ids, type: 'final', status: 'ok', chunks: 1, executed: EX.slice(0, 1) }); }
else if (mode === 'no-scope') { w({ ...ids, type: 'chunk', seq: 0, results: res }); w({ ...ids, type: 'final', status: 'ok', chunks: 1 }); }
else if (mode === 'chunks') { const n = 400; for (let s = 0; s < 4; s++) w({ ...ids, type: 'chunk', seq: s, results: Array.from({ length: n }, (_, i) => ({ id: 't' + s + '_' + i, outcome: 'passed' })) }); w({ ...ids, type: 'final', status: 'ok', chunks: 4, executed: EX }); }
else if (mode === 'missing-chunk') { w({ ...ids, type: 'chunk', seq: 1, results: res }); w({ ...ids, type: 'final', status: 'ok', chunks: 2, executed: EX }); }
`;

beforeAll(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-proto-')); workerFile = path.join(tmp, 'worker.cjs'); fs.writeFileSync(workerFile, WORKER); });
afterAll(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

const req = (o = {}) => P.makeRequest({ adapter: 'vitest', tests: ['x.test.js'], timeoutMs: 15000, ...o });
const go = (mode, o = {}, opts = {}) => {
  const r = req(o);
  r.env = { ...r.env, UKIT_WATCH_PID: String(process.pid), MODE: mode, REQ: r.requestId, ATT: r.attemptId, ACT: r.actionId, SNAP: r.snapshotId, CAND: r.candidateId, TESTS: r.tests.join(',') };
  return P.executeRequest(r, { ctx: { root: tmp }, worker: { cmd: process.execPath, args: [workerFile] }, dir: fs.mkdtempSync(path.join(tmp, 'w-')), ...opts }).then((res) => ({ res, r }));
};

describe('capability manifests', () => {
  it('every runner adapter has a conservative manifest', () => {
    for (const n of Object.keys(A.ADAPTERS)) {
      const m = A.adapterManifest(n);
      expect(m.protocol).toBe(1);
      expect(m.isolation.reuseSafe).toBe(false);
      expect(['case', 'file']).toContain(m.discovery.granularity);
      expect(Object.isFrozen(m)).toBe(true);
    }
    expect(A.adapterManifest('pytest').execution.granularity).toBe('case');
    expect(A.adapterManifest('node:test').implemented).toBe(false);
    expect(A.adapterManifest('nope')).toBeNull();
    expect(A.adapterManifest('__proto__')).toBeNull();
  });
});

describe('request validation', () => {
  it('accepts a valid request', () => expect(P.validateRequest(req()).ok).toBe(true));
  it.each([
    ['bad protocol', { protocol: 2 }], ['unknown adapter', { adapter: 'zzz' }], ['empty tests', { tests: [] }],
    ['bad id', { candidateId: 'a b' }], ['bad timeout', { timeoutMs: 0 }], ['bad env', { env: { 'A-B': 'x' } }], ['non-string env', { env: { A: 1 } }],
  ])('rejects %s', (_n, o) => expect(P.validateRequest(req(o)).ok).toBe(false));
  it('rejects an oversize request', () => expect(P.validateRequest(req({ inputs: { pad: 'x'.repeat(P.MAX_MESSAGE_BYTES) } })).ok).toBe(false));
  it('invalid request never runs and is infra-failure', async () => {
    const res = await P.executeRequest(req({ tests: [] }), { ctx: { root: tmp } });
    expect(res.status).toBe('infra-failure');
  });
  it('env is an allow-list', () => {
    const env = P.buildEnv(req({ env: { FOO: 'bar' } }), { PATH: '/bin', SECRET_TOKEN: 's' });
    expect(env).toEqual({ PATH: '/bin', FOO: 'bar' });
  });
});

describe('response handling', () => {
  it('valid worker: ok with echo', async () => {
    const { res, r } = await go('ok');
    expect(res.status).toBe('ok');
    expect(res.requestId).toBe(r.requestId); expect(res.candidateId).toBe(r.candidateId); expect(res.attemptId).toBe(r.attemptId);
    expect(res.results).toEqual([{ id: 'a', outcome: 'passed' }]);
  });
  it('failing test is test-failure, not infra', async () => expect((await go('fail')).res.status).toBe('test-failure'));
  it('malformed frame is rejected but valid frames still count', async () => {
    const { res } = await go('malformed');
    expect(res.status).toBe('ok'); expect(res.rejectedFrames[0].reason).toBe('malformed JSON');
  });
  it('oversize frame is rejected', async () => {
    const { res } = await go('oversize');
    expect(res.rejectedFrames.some((x) => x.reason === 'oversize frame')).toBe(true);
  });
  it('response for another candidate is rejected -> infra-failure, never ok', async () => {
    const { res } = await go('wrong-candidate');
    expect(res.status).toBe('infra-failure'); expect(res.rejectedFrames[0].reason).toMatch(/candidateId mismatch/);
  });
  it('validateResponse rejects mismatched ids and unknown status', () => {
    const r = req();
    expect(P.validateResponse({ protocol: 1, requestId: r.requestId, attemptId: r.attemptId, actionId: r.actionId, snapshotId: r.snapshotId, candidateId: 'x', status: 'ok' }, r).ok).toBe(false);
    expect(P.validateResponse({ protocol: 1, requestId: r.requestId, attemptId: r.attemptId, actionId: r.actionId, snapshotId: r.snapshotId, candidateId: r.candidateId, status: 'pass' }, r).ok).toBe(false);
    expect(P.validateResponse({ protocol: 1, requestId: r.requestId, attemptId: r.attemptId, actionId: r.actionId, snapshotId: r.snapshotId, candidateId: r.candidateId, status: 'ok' }, r).ok).toBe(true);
  });
  it('final ok contradicting failing results is infra-failure', async () => expect((await go('ok-with-failing')).res.status).toBe('infra-failure'));
  it('missing result chunk is infra-failure', async () => expect((await go('missing-chunk')).res.status).toBe('infra-failure'));
});

describe('crash / missing final frame', () => {
  it('crash mid-batch (SIGKILL) -> infra-failure, never ok', async () => {
    const { res } = await go('crash');
    expect(res.status).toBe('infra-failure'); expect(res.error).toMatch(/SIGKILL/);
  });
  it('clean exit without final frame -> infra-failure', async () => {
    const { res } = await go('exit-no-final');
    expect(res.status).toBe('infra-failure'); expect(res.error).toMatch(/no final frame/);
  });
  it('half-written final frame -> infra-failure', async () => {
    const { res } = await go('half-frame');
    expect(res.status).toBe('infra-failure'); expect(res.error).toMatch(/mid-frame/);
  });
  it('ok final but non-zero exit -> infra-failure', async () => expect((await go('ok-then-exit1')).res.status).toBe('infra-failure'));
  it('spawn failure -> infra-failure', async () => {
    const r = req();
    const res = await P.executeRequest(r, { ctx: { root: tmp }, worker: { cmd: path.join(tmp, 'no-such-binary') }, dir: fs.mkdtempSync(path.join(tmp, 'w-')) });
    expect(res.status).toBe('infra-failure');
  });
});

describe('timeout / cancel', () => {
  it('timeout -> timeout status, process tree killed', async () => {
    const { res } = await go('hang', { timeoutMs: 400 });
    expect(res.status).toBe('timeout');
  });
  it('cancel via AbortSignal -> cancelled', async () => {
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 300);
    const { res } = await go('hang', { timeoutMs: 15000 }, { signal: ac.signal });
    expect(res.status).toBe('cancelled');
  });
  it('already-aborted signal -> cancelled', async () => {
    const ac = new AbortController(); ac.abort();
    expect((await go('hang', {}, { signal: ac.signal })).res.status).toBe('cancelled');
  });
});

describe('control-channel isolation', () => {
  it('test output imitating a final ok frame (stdout and stderr) cannot produce PASS', async () => {
    const { res } = await go('imitate');
    expect(res.status).toBe('infra-failure'); expect(res.error).toMatch(/no final frame/);
  });
  it('imitation inside readFrames text with wrong ids is rejected', () => {
    const r = req();
    const forged = JSON.stringify({ protocol: 1, requestId: 'x', attemptId: r.attemptId, candidateId: r.candidateId, type: 'final', status: 'ok', chunks: 0 }) + '\n';
    expect(P.assembleResponse(r, forged).status).toBe('infra-failure');
  });
});

describe('large result / backpressure', () => {
  it('chunkResults keeps every frame under the limit and loses nothing', () => {
    const results = Array.from({ length: 5000 }, (_, i) => ({ id: `tests/some/long/path/file${i}.test.js > suite > case ${i}`, outcome: 'passed' }));
    const base = { protocol: 1, requestId: 'r', attemptId: 'a', candidateId: 'c' };
    const frames = P.chunkResults(base, results, { maxBytes: 20000 });
    expect(frames.length).toBeGreaterThan(5);
    for (const f of frames) expect(Buffer.byteLength(P.encodeFrame(f, 20000) )).toBeLessThanOrEqual(P.MAX_MESSAGE_BYTES);
    expect(frames.flatMap((f) => f.results)).toEqual(results);
  });
  it('encodeFrame refuses an oversize frame', () => expect(() => P.encodeFrame({ pad: 'x'.repeat(P.MAX_MESSAGE_BYTES) })).toThrow(/chunk/));
  it('multi-chunk worker result reassembles in order', async () => {
    const { res } = await go('chunks');
    expect(res.status).toBe('ok'); expect(res.results).toHaveLength(1600); expect(res.results[0].id).toBe('t0_0'); expect(res.results[1599].id).toBe('t3_399');
  });
});

describe('retry policy', () => {
  it('no policy: exactly one attempt', async () => {
    const r = req(); r.env = { MODE: 'crash', REQ: r.requestId, ATT: r.attemptId, CAND: r.candidateId, TESTS: r.tests.join(',') };
    const out = await P.executeWithPolicy(r, { ctx: { root: tmp }, worker: { cmd: process.execPath, args: [workerFile] } });
    expect(out.attempts).toHaveLength(1);
  });
  it('explicit policy retries infra-failure with a new attemptId (echo then mismatches the old env, still never ok)', async () => {
    const r = req(); r.env = { MODE: 'crash', REQ: r.requestId, ATT: r.attemptId, CAND: r.candidateId, TESTS: r.tests.join(',') };
    const out = await P.executeWithPolicy(r, { ctx: { root: tmp }, worker: { cmd: process.execPath, args: [workerFile] } }, { maxAttempts: 2, retryOn: ['infra-failure'] });
    expect(out.attempts).toHaveLength(2);
    expect(out.attempts[0].attemptId).not.toBe(out.attempts[1].attemptId);
    expect(out.final.status).not.toBe('ok');
  });
  it('test-failure is never retried', async () => {
    const r = req(); r.env = { MODE: 'fail', REQ: r.requestId, ATT: r.attemptId, ACT: r.actionId, SNAP: r.snapshotId, CAND: r.candidateId, TESTS: r.tests.join(',') };
    const out = await P.executeWithPolicy(r, { ctx: { root: tmp }, worker: { cmd: process.execPath, args: [workerFile] } }, { maxAttempts: 3, retryOn: ['infra-failure', 'test-failure'] });
    expect(out.attempts).toHaveLength(1);
  });
});

describe('hygiene', () => {
  it('detects leaked timer, global and env; clean action is clean', async () => {
    const clean = await H.checkAction(async () => { await new Promise((r) => setTimeout(r, 5)); });
    expect(clean.clean).toBe(true);
    let t;
    const dirty = await H.checkAction(() => { t = setInterval(() => {}, 1000); globalThis.__uveLeak = 1; process.env.UVE_LEAK = '1'; });
    clearInterval(t); delete globalThis.__uveLeak; delete process.env.UVE_LEAK;
    const kinds = dirty.findings.map((f) => f.kind);
    expect(kinds).toContain('globals'); expect(kinds).toContain('env');
    if (typeof process.getActiveResourcesInfo === 'function') expect(kinds).toContain('active-resources');
  });
  it('killProcessTree: POSIX signals the group, Windows uses taskkill /T (injected)', () => {
    const calls = [];
    expect(H.killProcessTree(42, { platform: 'linux', kill: (p, s) => calls.push([p, s]) }).how).toBe('process-group');
    expect(calls).toEqual([[-42, 'SIGKILL']]);
    const w = []; const r = H.killProcessTree(42, { platform: 'win32', run: (c, a) => { w.push([c, ...a]); return { status: 0 }; } });
    expect(w).toEqual([['taskkill', '/pid', '42', '/T', '/F']]); expect(r.ok).toBe(true);
    expect(H.killProcessTree(-1).ok).toBe(false);
    expect(H.killProcessTree(7, { platform: 'linux', kill: () => { const e = new Error('x'); e.code = 'ESRCH'; throw e; } }).ok).toBe(false);
  });
  it('recycle policy: by action count / rss / dirty, never mid-action', () => {
    expect(H.shouldRecycle({ busy: true, actions: 999, dirty: true, rssMb: 99999 }).recycle).toBe(false);
    expect(H.shouldRecycle({ busy: false, actions: 50, rssMb: 1 }).recycle).toBe(true);
    expect(H.shouldRecycle({ busy: false, actions: 1, rssMb: 2000 }).recycle).toBe(true);
    expect(H.shouldRecycle({ busy: false, actions: 1, rssMb: 1, dirty: true }).recycle).toBe(true);
    expect(H.shouldRecycle({ busy: false, actions: 1, rssMb: 1 }).recycle).toBe(false);
  });
});

describe('isolation policy wiring', () => {
  it('default policy is fresh-process batching with a diagnostic', () => {
    const d = B.isolationPolicy('vitest');
    expect(d.mode).toBe('fresh-process-batch');
    expect(d.reasons.join(' ')).toMatch(/reuseSafe/);
    expect(B.isolationPolicy('nope').mode).toBe('fresh-process-batch');
  });
});
