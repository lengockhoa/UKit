import { describe, it, expect, afterAll } from 'vitest';
import path from 'node:path';
import { answer, frameLines, processes, receiptIds } from '../helpers/uveBatchWorker.js';

const P = await import('../../template_project/.claude/ukit/index/uve-worker-protocol.mjs');
const H = await import('../../template_project/.claude/ukit/index/uve-worker-hygiene.mjs');
const A = await import('../../template_project/.claude/ukit/index/test-batches-adapters.mjs');
const B = await import('../../template_project/.claude/ukit/index/test-batches.mjs');

// Processes go through the batch runner, frames through its reader.
const p = processes(['tests/x.test.js']);
afterAll(() => p.cleanup());
const posix = it.skipIf(process.platform === 'win32');
const HANG = 'setInterval(()=>{},1000)';

const req = (o = {}) => P.makeRequest({ adapter: 'vitest', tests: ['x.test.js'], timeoutMs: 15000, ...o });
const RES = [{ id: 'a', outcome: 'passed' }];
const read = (build) => { const r = req(); const chunk = (o = {}) => ({ ...receiptIds(r), type: 'chunk', seq: 0, results: RES, ...o }); const final = (o = {}) => ({ ...receiptIds(r), type: 'final', status: 'ok', chunks: 1, executed: r.tests, ...o }); return { r, res: answer(r, build({ r, chunk, final })) }; };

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
  it('an invalid request is never answered ok, whatever the batch reported', () => {
    const r = P.batchReceipt({ req: req({ tests: [] }), result: { complete: true, results: RES, fileErrors: [] }, file: path.join(p.root, 'never.jsonl') });
    expect(r).toMatchObject({ status: 'infra-failure', unrepresentable: true, error: expect.stringMatching(/^invalid request/) });
  });
});

describe('response handling', () => {
  it('valid worker: ok with echo', () => {
    const { res, r } = read(({ chunk, final }) => frameLines(chunk(), final()));
    expect(res).toMatchObject({ ...receiptIds(r), status: 'ok', resultCount: 1, results: RES });
  });
  it('failing test is test-failure, not infra', () => expect(read(({ chunk, final }) => frameLines(chunk({ results: [{ id: 'a', outcome: 'failed' }] }), final({ status: 'test-failure' }))).res.status).toBe('test-failure'));
  it('malformed frame is rejected but valid frames still count', () => {
    const { res } = read(({ chunk, final }) => `{not json\n${frameLines(chunk(), final())}`);
    expect(res.status).toBe('ok'); expect(res.rejectedFrames[0].reason).toBe('malformed JSON');
  });
  it.each([300_000, 3_000_000])('oversize frame is rejected (%i bytes) and the frames after it still count', (n) => {
    const { res } = read(({ r, chunk, final }) => frameLines({ ...receiptIds(r), type: 'progress', pad: 'x'.repeat(n) }, chunk(), final()));
    expect(res.status).toBe('ok'); expect(res.rejectedFrames.some((x) => x.reason === 'oversize frame')).toBe(true);
  });
  it('response for another candidate is rejected -> infra-failure, never ok', () => {
    const { res } = read(({ chunk, final }) => frameLines(chunk({ candidateId: 'other' }), final({ candidateId: 'other' })));
    expect(res.status).toBe('infra-failure'); expect(res.rejectedFrames[0].reason).toMatch(/candidateId mismatch/);
  });
  it('validateResponse rejects mismatched ids and unknown status', () => {
    const r = req();
    expect(P.validateResponse({ protocol: 1, requestId: r.requestId, attemptId: r.attemptId, actionId: r.actionId, snapshotId: r.snapshotId, candidateId: 'x', status: 'ok' }, r).ok).toBe(false);
    expect(P.validateResponse({ protocol: 1, requestId: r.requestId, attemptId: r.attemptId, actionId: r.actionId, snapshotId: r.snapshotId, candidateId: r.candidateId, status: 'pass' }, r).ok).toBe(false);
    expect(P.validateResponse({ protocol: 1, requestId: r.requestId, attemptId: r.attemptId, actionId: r.actionId, snapshotId: r.snapshotId, candidateId: r.candidateId, status: 'ok' }, r).ok).toBe(true);
  });
  it('final ok contradicting failing results is infra-failure', () => expect(read(({ chunk, final }) => frameLines(chunk({ results: [{ id: 'a', outcome: 'failed' }] }), final())).res.status).toBe('infra-failure'));
  it('missing result chunk is infra-failure', () => expect(read(({ chunk, final }) => frameLines(chunk({ seq: 1 }), final({ chunks: 2 }))).res.status).toBe('infra-failure'));
});

describe('crash / missing final frame', () => {
  posix('crash mid-batch (SIGKILL) -> infra-failure, never ok', async () => {
    const res = await p.run("green();process.kill(process.pid,'SIGKILL')");
    expect(res.receipt.status).toBe('infra-failure'); expect(res.failureKind).toMatch(/killed/); expect(['SIGKILL', 'unknown']).toContain(res.signal); // the time wrapper hides which signal
   ; expect(res.complete).toBe(false);
  });
  it('clean exit without a report -> infra-failure', async () => {
    const res = await p.run('');
    expect(res.receipt).toMatchObject({ status: 'infra-failure', error: expect.stringMatching(/no report/) });
  });
  it('clean exit without final frame -> infra-failure', () => expect(read(({ chunk }) => frameLines(chunk())).res).toMatchObject({ status: 'infra-failure', error: expect.stringMatching(/no final frame/) }));
  it('half-written final frame -> infra-failure', () => expect(read(() => '{"protocol":1,"type":"final","status":"ok"').res).toMatchObject({ status: 'infra-failure', error: expect.stringMatching(/mid-frame/) }));
  it('ok final but non-zero exit -> infra-failure', async () => expect((await p.run('green();process.exitCode=2')).receipt.status).toBe('infra-failure'));
  it('green report but exit 1 -> test-failure, never ok', async () => expect((await p.run('green();process.exitCode=1')).receipt.status).toBe('test-failure'));
  it('spawn failure -> infra-failure', async () => {
    const res = await p.run(p.framework(path.join(p.root, 'no-such-binary'), () => []));
    expect(res).toMatchObject({ complete: false, receipt: { status: 'infra-failure' } });
  });
});

describe('timeout / cancel', () => {
  posix('timeout -> timeout status, process tree killed', async () => {
    const res = await p.run(HANG, { timeoutMs: 400 });
    expect(res.receipt).toMatchObject({ status: 'timeout', resourcesReleasable: true });
  });
  posix('cancel via AbortSignal -> cancelled', async () => {
    const ac = new AbortController(); setTimeout(() => ac.abort(), 300);
    expect((await p.run(HANG, { signal: ac.signal })).receipt.status).toBe('cancelled');
  });
  posix('already-aborted signal -> cancelled', async () => {
    const ac = new AbortController(); ac.abort();
    expect((await p.run(HANG, { signal: ac.signal })).receipt.status).toBe('cancelled');
  });
});

describe('control-channel isolation', () => {
  it('test output imitating a final ok frame (stdout and stderr) cannot produce PASS', async () => {
    const res = await p.run("const f=JSON.stringify({protocol:1,type:'final',status:'ok',chunks:0,executed:files});console.log(f);console.error(f)");
    expect(res.receipt.status).toBe('infra-failure'); expect(res.logTail).toContain('"type":"final"');
  });
  it('imitation inside readFrames text with wrong ids is rejected', () => {
    const r = req();
    const forged = JSON.stringify({ protocol: 1, requestId: 'x', attemptId: r.attemptId, candidateId: r.candidateId, type: 'final', status: 'ok', chunks: 0 }) + '\n';
    expect(answer(r, forged).status).toBe('infra-failure');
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
  it('multi-chunk worker result reassembles in order', () => {
    const { res } = read(({ chunk, final }) => frameLines(...[0, 1, 2, 3].map((s) => chunk({ seq: s, results: Array.from({ length: 400 }, (_, i) => ({ id: `t${s}_${i}`, outcome: 'passed' })) })), final({ chunks: 4 })));
    expect(res.status).toBe('ok'); expect(res.results).toHaveLength(1600); expect(res.results[0].id).toBe('t0_0'); expect(res.results[1599].id).toBe('t3_399');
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
