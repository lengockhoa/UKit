import { describe, it, expect, afterAll } from 'vitest';
import { answer, frameLines, processes, receiptIds } from '../helpers/uveBatchWorker.js';

const P = await import('../../template_project/.claude/ukit/index/uve-worker-protocol.mjs');

const req = (o = {}) => P.makeRequest({ adapter: 'vitest', tests: ['x.test.js'], timeoutMs: 15000, ...o });
const RES = [{ id: 'a', outcome: 'passed' }];
const go = (r, over = {}, final = {}) => answer(r, frameLines({ ...receiptIds(r), ...over, type: 'chunk', seq: 0, results: RES }, { ...receiptIds(r), ...over, type: 'final', status: 'ok', chunks: 1, executed: r.tests, ...final }));

describe('receipt binding (action/attempt/scope)', () => {
  it('late response from a previous attempt is rejected, never ok', () => {
    const res = go(req(), { attemptId: 'old-attempt' });
    expect(res.status).toBe('infra-failure'); expect(res.rejectedFrames.some((x) => /attemptId mismatch/.test(x.reason))).toBe(true);
  });
  it('frames for another snapshot are rejected', () => {
    const res = go(req(), { snapshotId: 'snap-other' });
    expect(res.status).toBe('infra-failure'); expect(res.rejectedFrames[0].reason).toMatch(/snapshotId mismatch/);
  });
  it('frames for another action are rejected', () => {
    const res = go(req(), { actionId: 'act-other' });
    expect(res.status).toBe('infra-failure'); expect(res.rejectedFrames[0].reason).toMatch(/actionId mismatch/);
  });
  it('partial result set (fewer test ids than requested) is incomplete, not pass', () => {
    const res = go(req({ tests: ['a.test.js', 'b.test.js', 'c.test.js'] }), {}, { executed: ['a.test.js'] });
    expect(res.status).toBe('infra-failure'); expect(res.incomplete).toBe(true); expect(res.error).toMatch(/1 of 3/);
  });
  it('final frame without an executed scope is incomplete', () => {
    const res = go(req(), {}, { executed: undefined });
    expect(res.status).toBe('infra-failure'); expect(res.incomplete).toBe(true);
  });
  it('ok response echoes the executed scope and all receipt ids', () => {
    const r = req({ tests: ['a.test.js', 'b.test.js'] }); const res = go(r);
    expect(res).toMatchObject({ ...receiptIds(r), status: 'ok', executed: ['a.test.js', 'b.test.js'] });
  });
  it('validateResponse rejects another action or snapshot', () => {
    const r = req(); const ok = { ...receiptIds(r), status: 'ok' };
    expect(P.validateResponse(ok, r).ok).toBe(true);
    expect(P.validateResponse({ ...ok, actionId: 'z' }, r).ok).toBe(false);
    expect(P.validateResponse({ ...ok, snapshotId: 'z' }, r).ok).toBe(false);
  });
});

describe('two-phase cancel ack', () => {
  const p = processes();
  afterAll(() => p.cleanup());
  const posix = it.skipIf(process.platform === 'win32');
  posix('cancel yields cancel-received then tree-cleaned, resources releasable', async () => {
    const ac = new AbortController(); setTimeout(() => ac.abort(), 300);
    const res = await p.run('setInterval(()=>{},1000)', { signal: ac.signal });
    expect(res.receipt).toMatchObject({ status: 'cancelled', acks: ['cancel-received', 'tree-cleaned'], resourcesReleasable: true });
  });
  it('kill issued but tree still alive: only cancel-received, NOT releasable', async () => {
    expect(await P.confirmGone(1, () => false, { tries: 2, delayMs: 1 })).toBe(false);
    const r = req(); const file = `${p.root}/control.jsonl`;
    for (const result of [{ cancelled: true, acks: ['cancel-received'] }, { timedOut: true, acks: ['cancel-received'] }]) {
      expect(P.batchReceipt({ req: r, result, file })).toMatchObject({ status: result.cancelled ? 'cancelled' : 'timeout', acks: ['cancel-received'], resourcesReleasable: false });
    }
  });
  posix('timeout also reports both acks', async () => {
    const res = await p.run('setInterval(()=>{},1000)', { timeoutMs: 300 });
    expect(res.receipt).toMatchObject({ status: 'timeout', acks: ['cancel-received', 'tree-cleaned'], resourcesReleasable: true });
  });
  it('processTreeGone: ESRCH means gone, alive means not', () => {
    const esrch = () => { const e = new Error('x'); e.code = 'ESRCH'; throw e; };
    expect(P.processTreeGone(5, { platform: 'linux', kill: esrch })).toBe(true);
    expect(P.processTreeGone(5, { platform: 'linux', kill: () => true })).toBe(false);
    expect(P.processTreeGone(5, { platform: 'win32', kill: esrch })).toBe(true);
  });
});
