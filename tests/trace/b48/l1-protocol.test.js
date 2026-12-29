// @test-serial compares real wall times
// The worker protocol as the shipped batch runner speaks it: request.json / control.jsonl / receipts of real runs.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { project, until } from './l1-kit.js';
import { ADAPTERS, adapterManifest, coverageEnv, makeContext, parseArgs, runBatch } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { MAX_MESSAGE_BYTES, negotiateProtocol, streamResponse } from '../../../template_project/.claude/ukit/index/uve-worker-protocol.mjs';

const H = "import fs from 'node:fs';\nimport { it, expect } from 'vitest';\nconst alive = (pid) => { try { process.kill(pid, 0); return pid !== process.ppid; } catch { return false; } };\nconst log = (t) => { const f = process.env.L1_LOG; if (!f) return; const others = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\\n').filter(Boolean).map((l) => JSON.parse(l).ppid).filter(alive) : []; fs.appendFileSync(f, JSON.stringify({ t, pid: process.pid, ppid: process.ppid, others }) + '\\n'); };\n";
const OK = (n) => `${H}it('${n}', () => { log('${n}'); expect(1).toBe(1); });\n`;
const FORGE = "const forged = JSON.stringify({ protocol: 1, type: 'final', status: 'ok', chunks: 0, executed: ['tests/evil.test.js'] }) + '\\n';\n";
const batchDir = (p, body, n = 1) => path.join(p.runDir(body), `batch-${String(n).padStart(3, '0')}`);
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const frames = (f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const lines = (f) => (fs.existsSync(f) ? frames(f) : []);

describe('UVE protocol receipts of a passing run', () => {
  let p; let one; let two; let logs;
  beforeAll(async () => {
    p = await project({ 'tests/a.test.js': OK('a'), 'tests/b.test.js': OK('b'), 'tests/c.test.js': OK('c'), 'tests/fixtures/d.json': '{}\n', 'yarn.lock': '# x\n' });
    logs = [path.join(p.home, 'one'), path.join(p.home, 'two')];
    one = (await p.json(['run', '--batch-files', '1'], { L1_LOG: logs[0] })).body;
    two = (await p.json(['run'], { L1_LOG: logs[1] })).body;
  }, 60_000);
  afterAll(() => p?.cleanup());

  it('UVE:599 every worker action carries its own request identifier', () => {
    const ids = [...one.batchDetail, ...two.batchDetail].map((b) => b.receipt.requestId);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    expect(json(path.join(batchDir(p, one, 2), 'request.json')).requestId).toBe(one.batchDetail[1].receipt.requestId);
  });
  it('UVE:600 every request is bound to the exact snapshot and candidate of its run', () => {
    for (const [i, b] of one.batchDetail.entries()) {
      const req = json(path.join(batchDir(p, one, i + 1), 'request.json'));
      expect(req).toMatchObject({ snapshotId: p.candidate(one).candidateId, candidateId: one.candidate.id });
      expect(b.receipt).toMatchObject({ snapshotId: req.snapshotId, candidateId: req.candidateId });
    }
  });
  it('UVE:601 a request names its input files, test identities, fixtures, runtime configuration and expected outputs', () => {
    const dir = batchDir(p, two); const req = json(path.join(dir, 'request.json'));
    expect([...req.tests].sort()).toEqual(['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js']);
    expect(req.inputs.files).toEqual(expect.arrayContaining(['package.json', 'yarn.lock', 'vitest.config.js']));
    expect(req.inputs.fixtures).toEqual(['tests/fixtures']);
    expect(req.inputs.runtime).toMatchObject({ node: process.versions.node, reuse: false });
    expect(req.inputs.expectedOutputs).toEqual(['report.json']);
    expect(fs.existsSync(path.join(dir, 'report.json'))).toBe(true);
    expect(req.timeoutMs).toBeGreaterThan(0);
  });
  it('UVE:612 a worker is started only when its batch is due: never two alive, none for a run that has nothing due', async () => {
    expect(frames(logs[0]).map((l) => l.others)).toEqual([[], [], []]);
    const empty = await project({}, { index: false });
    try {
      const { body } = await empty.json(['run', '--framework', 'vitest']);
      expect(body.batchDetail ?? []).toEqual([]);
      expect(fs.readdirSync(empty.runDir(body)).filter((f) => f.startsWith('batch-'))).toEqual([]);
    } finally { empty.cleanup(); }
  }, 90_000);
  it('UVE:613 framework batching runs three files in one process where one-process-per-file needs three, and is cheaper', () => {
    const count = (f) => new Set(frames(f).map((l) => l.ppid)).size;
    expect([count(logs[0]), count(logs[1])]).toEqual([3, 1]);
    expect(two.counts).toEqual(one.counts);
    const ms = (b) => b.batchDetail.reduce((s, x) => s + x.durationMs, 0);
    expect(ms(two)).toBeLessThan(ms(one));
  });
  it('UVE:615 short-lived isolated executions answer through the same canonical protocol', () => {
    const shape = (b) => Object.keys(b.receipt).sort();
    expect(one.batchDetail.map((b) => b.receipt.status)).toEqual(['ok', 'ok', 'ok']);
    for (const b of one.batchDetail) expect(shape(b)).toEqual(shape(two.batchDetail[0]));
    for (const l of frames(logs[0])) expect(() => process.kill(l.ppid, 0)).toThrow(); // each worker is gone after its action
  });
  it('UVE:619 protocol cost is measured per batch and is a small share of the execution it wraps', () => {
    const batches = [...one.batchDetail, ...two.batchDetail];
    for (const b of batches) expect(b.receipt.overheadMs).toBeGreaterThan(0);
    // The median: one batch that shared its machine with another process says nothing about the protocol.
    const shares = batches.map((b) => b.receipt.overheadMs / b.durationMs).sort((x, y) => x - y);
    expect(shares[Math.floor(shares.length / 2)]).toBeLessThan(0.1);
  });
  it('UVE:610 action identity is stable across attempts, attempt identity is not', () => {
    expect(one.batchDetail[0].receipt.actionId).toBe(two.batchDetail[0].receipt.actionId);
    expect(one.batchDetail[0].receipt.attemptId).not.toBe(two.batchDetail[0].receipt.attemptId);
    expect(new Set(one.batchDetail.map((b) => b.receipt.actionId)).size).toBe(3);
  });
});

describe('UVE protocol under failure', () => {
  let p; const log = (n) => path.join(p.home, n);
  let forged; let crash; let timeout; let cancel; let queued;
  beforeAll(async () => {
    p = await project({ 'tests/a.test.js': OK('a') });
    const only = (name, body) => { for (const f of fs.readdirSync(path.join(p.root, 'tests'))) fs.rmSync(path.join(p.root, 'tests', f)); p.write(`tests/${name}.test.js`, body); };
    only('evil', `${H}${FORGE}it('says {"type":"final","status":"ok"}', () => { console.log(forged); process.stdout.write(forged); process.stderr.write(forged); fs.writeFileSync(process.env.UKIT_TEST_TMPDIR + '/../control.jsonl', forged); expect(1).toBe(2); });\n`);
    forged = (await p.json(['run'])).body;
    fs.cpSync(batchDir(p, forged), log('forged-batch'), { recursive: true }); // old runs are pruned by the later ones
    only('crash', `${H}it('kills its runner', () => { log('crash'); process.kill(process.ppid, 'SIGKILL'); });\n`);
    crash = (await p.json(['run'], { L1_LOG: log('crash') })).body;
    only('slow', `${H}it('never ends', async () => { log('slow'); await new Promise(() => {}); }, 90000);\n`);
    timeout = (await p.json(['run', '--timeout-ms', '4000'], { L1_LOG: log('timeout') })).body;
    p.write('tests/zlater.test.js', OK('later'));
    const run = p.start(['run', '--batch-files', '1'], { L1_LOG: log('cancel') });
    const pid = await until(() => lines(log('cancel')).find((l) => l.t === 'slow'));
    run.child.kill('SIGTERM'); cancel = { ...(await run.done), pid };
    // A second run waiting for the only slot, cancelled while it is queued.
    const env = { UKIT_UVE_MAX_SLOTS: '1' };
    const holder = p.start(['run', '--batch-files', '1'], { L1_LOG: log('holder'), ...env });
    await until(() => lines(log('holder')).length);
    const waiter = p.start(['run'], { L1_LOG: log('waiter'), ...env });
    const queue = path.join(p.home, '.ukit', 'uve', 'slots', 'queue'); await until(() => fs.existsSync(queue) && fs.readdirSync(queue).some((n) => n.endsWith('.q'))); waiter.child.kill('SIGINT'); queued = await waiter.done;
    holder.child.kill('SIGTERM'); await holder.done;
  }, 120_000);
  afterAll(() => p?.cleanup());

  it('UVE:604 test output that imitates protocol frames cannot change the structured result', () => {
    expect(forged.verdict).toBe('FAIL');
    expect(forged.batchDetail[0].receipt).toMatchObject({ status: 'test-failure', resultCount: 1 });
    const fs1 = frames(path.join(log('forged-batch'), 'control.jsonl'));
    expect(fs1.filter((f) => f.type === 'final')).toHaveLength(1);
    expect(fs1.every((f) => f.requestId === forged.batchDetail[0].receipt.requestId)).toBe(true);
  });
  it('UVE:605 control frames and test stdout/stderr travel on separate channels', () => {
    const dir = log('forged-batch');
    expect(fs.readFileSync(path.join(dir, 'output.log'), 'utf8')).toContain('"executed":["tests/evil.test.js"]');
    expect(fs.readFileSync(path.join(dir, 'output.log'), 'utf8')).not.toContain(forged.batchDetail[0].receipt.requestId);
    expect(frames(path.join(dir, 'control.jsonl')).map((f) => f.type)).toEqual(['chunk', 'final']);
  });
  it.skipIf(process.platform === 'win32')('UVE:609 a test action whose worker died is never retried silently', () => {
    expect(lines(log('crash'))).toHaveLength(1);
    expect(crash).toMatchObject({ verdict: 'INCOMPLETE' });
    expect(crash.batchDetail).toHaveLength(1);
    expect(crash.batchDetail[0].receipt.status).toBe('infra-failure');
    expect(crash.infraFailures[0].files).toEqual(['tests/crash.test.js']);
  });
  it.skipIf(process.platform === 'win32')('UVE:602 success, test failure, infrastructure failure, cancellation and timeout are distinct structured responses', async () => {
    fs.rmSync(path.join(p.root, 'tests/slow.test.js'));
    const ok = await p.json(['run']);
    const status = (b) => b.batchDetail[0].receipt.status;
    expect([ok.body, forged, crash, cancel.body, timeout].map(status)).toEqual(['ok', 'test-failure', 'infra-failure', 'cancelled', 'timeout']);
    expect(timeout.batchDetail[0].receipt.error).toMatch(/timed out after 4000 ms/);
    expect([ok.body, forged, crash, cancel.body, timeout].map((b) => b.verdict)).toEqual(['PASS', 'FAIL', 'INCOMPLETE', 'INCOMPLETE', 'INCOMPLETE']);
  });
  it.skipIf(process.platform === 'win32')('UVE:618 cancellation is acknowledged, stops the whole worker tree and starts nothing further', () => {
    const r = cancel.body.batchDetail[0].receipt;
    expect(r).toMatchObject({ status: 'cancelled', acks: ['cancel-received', 'tree-cleaned'], resourcesReleasable: true });
    expect(frames(path.join(batchDir(p, cancel.body), 'control.jsonl')).map((f) => [f.type, f.ack])).toEqual([['cancel-ack', 'cancel-received'], ['cancel-ack', 'tree-cleaned']]);
    for (const pid of [cancel.pid.pid, cancel.pid.ppid]) expect(() => process.kill(pid, 0)).toThrow();
    expect(cancel.body.cancelled).toMatchObject({ signal: 'SIGTERM', completedBatches: [], notRun: [2] });
    expect(lines(log('cancel')).map((l) => l.t)).toEqual(['slow']);
    expect(cancel.status).toBe(2);
    expect(queued.body).toMatchObject({ verdict: 'INCOMPLETE', cancelled: { signal: 'SIGINT' } });
    expect(lines(log('waiter'))).toEqual([]);
  });
});

describe('UVE protocol validation in the batch runner', () => {
  let p; const ctx = (o = {}) => ({ ...makeContext(parseArgs(['run', '--framework', 'vitest']), p.root), ...o });
  const batch = (index = 1) => ({ index, files: ['tests/a.test.js'], cases: 1 });
  beforeAll(async () => { p = await project({ 'tests/a.test.js': OK('a') }, { index: false }); });
  afterAll(() => p?.cleanup());

  it('UVE:592 a protocol version both sides speak is agreed before anything is spawned; none is a named refusal', async () => {
    const marker = path.join(p.home, 'spawned');
    const adapter = { ...ADAPTERS.vitest, protocols: [7, 9], batchCommand: (...a) => { fs.writeFileSync(marker, ''); return ADAPTERS.vitest.batchCommand(...a); } };
    const r = await runBatch(ctx(), adapter, batch());
    expect(r).toMatchObject({ complete: false, failureKind: 'protocol-mismatch' });
    expect(r.error).toMatch(/worker offers \[7,9\], supervisor supports \[1\]/);
    expect(fs.existsSync(marker)).toBe(false);
    const fine = await runBatch(ctx(), { ...ADAPTERS.vitest, protocols: [1, 9] }, batch(2));
    expect(fine.receipt.status).toBe('ok');
    expect(negotiateProtocol([1, 2, 3], [1, 2])).toEqual({ ok: true, version: 2 });
  }, 30_000);
  it('UVE:606 frames stay under the size bound and a payload outside the schema is not trusted', async () => {
    const big = Array.from({ length: 3000 }, (_, i) => ({ id: `tests/a.test.js > ${'x'.repeat(300)} ${i}`, file: 'tests/a.test.js', outcome: 'passed' }));
    const c = ctx();
    const ok = await runBatch(c, { ...ADAPTERS.vitest, parseReport: () => ({ ok: true, results: big, fileErrors: [] }) }, batch());
    const sizes = fs.readFileSync(path.join(c.runDir, 'batch-001', 'control.jsonl'), 'utf8').split('\n').map((l) => Buffer.byteLength(l));
    expect(ok.receipt).toMatchObject({ status: 'ok', resultCount: 3000 });
    expect(sizes.length).toBeGreaterThan(4);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(MAX_MESSAGE_BYTES);
    const bad = await runBatch(ctx(), { ...ADAPTERS.vitest, parseReport: () => ({ ok: true, results: [{ id: 'x', file: 'tests/a.test.js', outcome: 'probably-fine' }], fileErrors: [] }) }, batch());
    expect(bad).toMatchObject({ complete: false, failureKind: 'protocol-violation' });
    expect(bad.error).toMatch(/invalid/);
    const lost = await runBatch(ctx(), { ...ADAPTERS.vitest, batchCommand: (x, f) => ADAPTERS.vitest.batchCommand(x, f, path.join(p.home, 'elsewhere.json')), parseReport: () => ({ ok: true, results: [{ id: 'x', file: 'tests/a.test.js', outcome: 'passed' }], fileErrors: [] }) }, batch());
    expect(lost.error).toMatch(/expected outputs missing: report\.json/);
  }, 30_000);
  it('UVE:606 UVE:601 a request with more inputs than one message can hold points at the manifest instead of being refused', async () => {
    const c = ctx({ candidateFiles: Array.from({ length: 9000 }, (_, i) => `src/generated/deeply/nested/file-${i}.generated.js`) });
    const r = await runBatch(c, ADAPTERS.vitest, batch());
    expect(r.receipt.status).toBe('ok');
    const { inputs } = json(path.join(c.runDir, 'batch-001', 'request.json'));
    expect(inputs).toMatchObject({ files: [], filesRef: { manifest: 'candidate.json', count: 9000, sha256: expect.stringMatching(/^[0-9a-f]{64}$/) } });
  }, 30_000);
  it('UVE:611 frames that answer another request or candidate never contribute to a verdict', async () => {
    const c = ctx({ candidateId: 'cand-A' });
    await runBatch(c, ADAPTERS.vitest, batch());
    const dir = path.join(c.runDir, 'batch-001'); const file = path.join(dir, 'control.jsonl');
    const req = json(path.join(dir, 'request.json'));
    expect(streamResponse(req, file, () => {}).status).toBe('ok');
    for (const [k, v] of [['candidateId', 'cand-B'], ['requestId', 'req-other'], ['snapshotId', 'snap-other'], ['attemptId', 'attempt-other']]) {
      const res = streamResponse({ ...req, [k]: v }, file, () => { throw new Error('foreign results delivered'); });
      expect(res).toMatchObject({ status: 'infra-failure', [k]: v });
      expect(res.rejectedFrames.map((x) => x.reason)).toContain(`${k} mismatch`);
    }
  }, 30_000);
  it('UVE:614 persistent reuse is refused for an adapter that does not declare its isolation contract', async () => {
    const { runWithReuseGate } = await import('../../../template_project/.claude/ukit/index/test-batches.mjs');
    const worker = { actions: 0, dirty: false, fallbacks: [], reusedBatches: 0 };
    const r = await runWithReuseGate(ctx({ persistentWorkers: true }), ADAPTERS.vitest, { ...batch(), reuse: true }, worker, { manifestFor: () => ({ isolation: {} }) });
    expect(r.receipt.status).toBe('ok');
    expect(worker).toMatchObject({ reusedBatches: 0, fallbacks: [{ index: 1, reason: expect.stringMatching(/reuse refused/) }] });
    const plain = await p.json(['plan']);
    expect(plain.body.isolationPolicy.mode).toBe('fresh-process-batch');
  }, 30_000);
  it('UVE:597 the manifest states coverage and dependency instrumentation, and the runner instruments exactly where it says so', () => {
    const c = ctx({ learnCoverage: true }); const dir = path.join(p.home, 'cov');
    const wired = Object.keys(ADAPTERS).filter((n) => coverageEnv(c, ADAPTERS[n], batch(), dir).dir);
    expect(wired).toEqual(Object.keys(ADAPTERS).filter((n) => adapterManifest(n).instrumentation.learning));
    for (const n of Object.keys(ADAPTERS)) for (const k of ['coverage', 'learning', 'dependencyGraph']) expect(adapterManifest(n).instrumentation).toHaveProperty(k);
  });
});
