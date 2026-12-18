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

describe('receipt binding (action/attempt/scope)', () => {
  it('late response from a previous attempt is rejected, never ok', async () => {
    const { res } = await go('late-attempt');
    expect(res.status).toBe('infra-failure'); expect(res.rejectedFrames.some((x) => /attemptId mismatch/.test(x.reason))).toBe(true);
  });
  it('frames for another snapshot are rejected', async () => {
    const { res } = await go('wrong-snapshot');
    expect(res.status).toBe('infra-failure'); expect(res.rejectedFrames[0].reason).toMatch(/snapshotId mismatch/);
  });
  it('frames for another action are rejected', async () => {
    const { res } = await go('wrong-action');
    expect(res.status).toBe('infra-failure'); expect(res.rejectedFrames[0].reason).toMatch(/actionId mismatch/);
  });
  it('partial result set (fewer test ids than requested) is incomplete, not pass', async () => {
    const { res } = await go('partial', { tests: ['a.test.js', 'b.test.js', 'c.test.js'] });
    expect(res.status).toBe('infra-failure'); expect(res.incomplete).toBe(true); expect(res.error).toMatch(/1 of 3/);
  });
  it('final frame without an executed scope is incomplete', async () => {
    const { res } = await go('no-scope');
    expect(res.status).toBe('infra-failure'); expect(res.incomplete).toBe(true);
  });
  it('ok response echoes the executed scope and all receipt ids', async () => {
    const { res, r } = await go('ok', { tests: ['a.test.js', 'b.test.js'] });
    expect(res.status).toBe('ok'); expect(res.executed.sort()).toEqual(['a.test.js', 'b.test.js']);
    expect(res.actionId).toBe(r.actionId); expect(res.snapshotId).toBe(r.snapshotId);
  });
  it('validateResponse rejects another action or snapshot', () => {
    const r = req(); const ok = { protocol: 1, requestId: r.requestId, attemptId: r.attemptId, actionId: r.actionId, snapshotId: r.snapshotId, candidateId: r.candidateId, status: 'ok' };
    expect(P.validateResponse(ok, r).ok).toBe(true);
    expect(P.validateResponse({ ...ok, actionId: 'z' }, r).ok).toBe(false);
    expect(P.validateResponse({ ...ok, snapshotId: 'z' }, r).ok).toBe(false);
  });
});

describe('two-phase cancel ack', () => {
  it('cancel yields cancel-received then tree-cleaned, resources releasable', async () => {
    const ac = new AbortController(); const seen = [];
    setTimeout(() => ac.abort(), 300);
    const { res } = await go('hang', {}, { signal: ac.signal, onAck: (a) => seen.push(a) });
    expect(res.status).toBe('cancelled'); expect(res.acks).toEqual(['cancel-received', 'tree-cleaned']); expect(res.resourcesReleasable).toBe(true);
    expect(seen).toEqual(['cancel-received', 'tree-cleaned']);
  });
  it('kill issued but tree still alive: only cancel-received, NOT releasable', async () => {
    const ac = new AbortController(); setTimeout(() => ac.abort(), 200);
    const { res } = await go('hang', {}, { signal: ac.signal, isGone: () => false, confirmTries: 2 });
    expect(res.status).toBe('cancelled'); expect(res.acks).toEqual(['cancel-received']); expect(res.resourcesReleasable).toBe(false);
  });
  it('timeout also reports both acks', async () => {
    const { res } = await go('hang', { timeoutMs: 300 });
    expect(res.status).toBe('timeout'); expect(res.acks).toEqual(['cancel-received', 'tree-cleaned']); expect(res.resourcesReleasable).toBe(true);
  });
  it('processTreeGone: ESRCH means gone, alive means not', () => {
    expect(P.processTreeGone(5, { platform: 'linux', kill: () => { const e = new Error('x'); e.code = 'ESRCH'; throw e; } })).toBe(true);
    expect(P.processTreeGone(5, { platform: 'linux', kill: () => true })).toBe(false);
    expect(P.processTreeGone(5, { platform: 'win32', kill: () => { const e = new Error('x'); e.code = 'ESRCH'; throw e; } })).toBe(true);
  });
});

