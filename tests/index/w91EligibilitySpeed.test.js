// @test-size small
// V5-15 eligibility before speed and meaningful performance choice (wave 9): the batch runner only takes the faster
// persistent-reuse option when a credible equivalent-workload measurement says it is faster AND outcome-equivalent, the
// capability manifest agrees, and a reused batch that is not clean still falls back to a fresh process.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  benchReuseDecision, isolationPolicy, runWithReuseGate, compileCacheEnv, REUSE_MIN_SPEEDUP_RATIO,
} from '../../template_project/.claude/ukit/index/test-batches.mjs';
import { decideAcceptance } from '../../template_project/.claude/ukit/index/decision-accept.mjs';

const CLEAN = { batchMs: [1000, 1050, 990], reuseMs: [700, 720], orderDiffs: { reuseVsFresh: [], reuseForwardVsReversed: [] }, batchCode: 0, reuseCodes: [0, 0] };
const credible = () => ({ decision: benchReuseDecision(CLEAN) });
const reuseSafeVitest = () => isolationPolicy('vitest', { evidence: credible() });

describe('V5-15 bench decision: fastest eligible option on a credible comparison', () => {
  // V5-15 #65 #265
  it('selects reuse when it is clearly faster and outcome-equivalent on the same files', () => {
    const d = benchReuseDecision(CLEAN);
    expect(d).toMatchObject({ persistentReuse: true, bestBatchMs: 990, bestReuseMs: 700, speedupVsBatch: 1.41, reason: 'faster and order-independent in this sample' });
  });

  // V5-15 #262 #263 #67
  it('a faster option that changes outcomes vs fresh does not qualify, however much faster it is', () => {
    const d = benchReuseDecision({ ...CLEAN, reuseMs: [100], orderDiffs: { reuseVsFresh: [{ id: 'a > b', a: 'passed', b: 'failed' }], reuseForwardVsReversed: [] } });
    expect(d.persistentReuse).toBe(false);
    expect(d.reason).toContain('order/isolation dependence observed (1 outcome differences vs fresh, 0 between orders');
    expect(d.speedupVsBatch).toBe(9.9);
  });

  // V5-15 #279 #408
  it('discriminates each condition separately: order difference, exit code difference and too-small speedup each refuse', () => {
    expect(benchReuseDecision({ ...CLEAN, orderDiffs: { reuseVsFresh: [], reuseForwardVsReversed: [{ id: 'x' }] } }).persistentReuse).toBe(false);
    expect(benchReuseDecision({ ...CLEAN, reuseCodes: [0, 1] }).reason).toContain('exit codes 0/1 vs 0');
    const slow = benchReuseDecision({ ...CLEAN, reuseMs: [800] });
    expect(slow.persistentReuse).toBe(false);
    expect(slow.reason).toBe('best reuse 800 ms is not >=20% faster than best per-batch 990 ms');
  });

  // V5-15 #412 #402
  it('compares the best observation of each mode so a single slow baseline run cannot manufacture a speedup', () => {
    const d = benchReuseDecision({ ...CLEAN, batchMs: [5000, 820], reuseMs: [700] });
    expect(d.bestBatchMs).toBe(820);
    expect(d.persistentReuse).toBe(false);
    expect(REUSE_MIN_SPEEDUP_RATIO).toBe(0.8);
  });

  // V5-15 #206 #273 #410
  it('a missing measurement is kept unverified and never treated as a pass', () => {
    const d = benchReuseDecision({ batchMs: [1000], reuseMs: [] });
    expect(d).toMatchObject({ persistentReuse: false, speedupVsBatch: null, reason: 'no comparable measurement for both modes (unverified)' });
    expect(isolationPolicy('vitest', { evidence: { decision: d } }).reasons.join(' ')).toContain('bench evidence rejects reuse: no comparable measurement');
  });

  // V5-15 #214 #406
  it('the committed bench evidence recomputes to the same decision under the shared rule', () => {
    const ev = JSON.parse(fs.readFileSync(path.resolve('docs/release/evidence/uve-isolation-bench.json'), 'utf8'));
    const re = benchReuseDecision({
      batchMs: ev.decision.batchMsObservations, reuseMs: [ev.modes.persistentReuse.ms, ev.modes.persistentReuseReversed.ms],
      orderDiffs: ev.orderDependence, batchCode: ev.modes.oneProcessPerBatch.code, reuseCodes: [ev.modes.persistentReuse.code, ev.modes.persistentReuseReversed.code],
    });
    expect(re.persistentReuse).toBe(ev.decision.persistentReuse);
    expect(re.bestBatchMs).toBe(ev.decision.bestBatchMs);
    expect(re.bestReuseMs).toBe(ev.decision.bestReuseMs);
    expect(ev.modes.persistentReuse.failing).toBe(ev.modes.oneProcessPerBatch.failing);
  });
});

describe('V5-15 isolation policy: eligibility before speed', () => {
  // V5-15 #63 #64 #264
  it('credible faster evidence alone is not enough: the vitest manifest still says reuseSafe=false', () => {
    const p = reuseSafeVitest();
    expect(p.mode).toBe('fresh-process-batch');
    expect(p.reasons).toEqual([expect.stringMatching(/^manifest reuseSafe=false \(module\/global state may leak/)]);
  });

  // V5-15 #267
  it('records the source of every refusal: manifest and bench evidence are named separately', () => {
    const p = isolationPolicy('jest', { evidence: { decision: benchReuseDecision({ ...CLEAN, reuseMs: [990] }) } });
    expect(p.reasons).toHaveLength(2);
    expect(p.reasons[0]).toMatch(/^manifest reuseSafe=false/);
    expect(p.reasons[1]).toMatch(/^bench evidence rejects reuse: best reuse 990 ms/);
  });

  // V5-15 #420 #217
  it('an adapter without a capability manifest is a stated inapplicable case and runs fresh', () => {
    expect(isolationPolicy('mocha', { evidence: credible() })).toEqual({ mode: 'fresh-process-batch', reasons: ['no capability manifest for mocha: unknown isolation, fresh process'] });
  });

  // V5-15 #211 #416
  it('the explicit owner opt-in is honoured only for adapters that implement reuse', () => {
    expect(isolationPolicy('vitest', { persistent: true }).mode).toBe('persistent-reuse');
    expect(isolationPolicy('pytest', { persistent: true, evidence: credible() }).mode).toBe('fresh-process-batch');
    expect(isolationPolicy('cargo', { persistent: true }).mode).toBe('fresh-process-batch');
  });

  // V5-15 #268 #76
  it('the decision is reevaluated when the input evidence changes: a later order-dependent bench withdraws reuse', () => {
    const later = benchReuseDecision({ ...CLEAN, orderDiffs: { reuseVsFresh: [{ id: 'x' }], reuseForwardVsReversed: [] } });
    expect(credible().decision.persistentReuse).toBe(true);
    expect(isolationPolicy('vitest', { evidence: { decision: later } }).reasons.join(' ')).toContain('bench evidence rejects reuse: order/isolation dependence observed');
  });
});

describe('V5-15 reuse fast path keeps outcomes and controls', () => {
  const adapter = { name: 'vitest', reuseArgs: ['--pool=forks'] };
  const worker = () => ({ actions: 0, dirty: false, fallbacks: [], reusedBatches: 0 });
  const res = (outcome) => ({ complete: true, fileErrors: [], silentFiles: [], results: [{ id: 'f > t', outcome }], peakRss: null });
  const runner = (seq) => { const calls = []; return { calls, runBatch: async (c) => { calls.push(c.reuse === true ? 'reuse' : 'fresh'); return seq.shift(); } }; };
  const batch = { index: 1, files: ['f'], reuse: true };

  // V5-15 #403 #407 #209
  it('a failing reused batch is confirmed in a fresh process; the fresh pass is what counts', async () => {
    const w = worker(); const d = runner([res('failed'), res('passed')]);
    const out = await runWithReuseGate({ persistentWorkers: true }, adapter, batch, w, d);
    expect(d.calls).toEqual(['reuse', 'fresh']);
    expect(out.results[0].outcome).toBe('passed');
    expect(w.fallbacks).toEqual([{ index: 1, reason: 'contamination: fresh process is cleaner than reused worker', reusedFailures: 1, freshFailures: 0 }]);
  });

  // V5-15 #403 #415 #207
  it('a real failure stays a failure on the fast path (no saved time from skipping it)', async () => {
    const w = worker(); const d = runner([res('failed'), res('failed')]);
    const out = await runWithReuseGate({ persistentWorkers: true }, adapter, batch, w, d);
    expect(out.results[0].outcome).toBe('failed');
    expect(w.dirty).toBe(false);
    expect(w.fallbacks[0].reason).toBe('reused batch not clean; fresh process confirms the same outcome');
  });

  // V5-15 #409 #280
  it('a clean reused batch runs exactly once: no duplicate fresh run', async () => {
    const w = worker(); const d = runner([res('passed')]);
    await runWithReuseGate({ persistentWorkers: true }, adapter, batch, w, d);
    expect(d.calls).toEqual(['reuse']);
    expect(w.reusedBatches).toBe(1);
    expect(w.actions).toBe(1);
  });

  // V5-15 #210 #419
  it('an incomplete (crashed) reused batch is never accepted and is rerun fresh', async () => {
    const w = worker(); const d = runner([{ ...res('passed'), complete: false }, res('passed')]);
    const out = await runWithReuseGate({ persistentWorkers: true }, adapter, batch, w, d);
    expect(d.calls).toEqual(['reuse', 'fresh']);
    expect(out.complete).toBe(true);
  });

  // V5-15 #211
  it('the compile cache fast path never overrides a user value and honours the opt-out', () => {
    const ctx = { root: '/proj' };
    expect(compileCacheEnv(ctx, { name: 'vitest' }, {})).toEqual({ NODE_COMPILE_CACHE: path.join('/proj', '.ukit', 'storage', 'cache', 'node-compile') });
    expect(compileCacheEnv(ctx, { name: 'vitest' }, { NODE_COMPILE_CACHE: '/mine' })).toEqual({});
    expect(compileCacheEnv(ctx, { name: 'jest' }, { UKIT_NODE_COMPILE_CACHE: '0' })).toEqual({});
    expect(compileCacheEnv(ctx, { name: 'pytest' }, {})).toEqual({});
  });
});

describe('V5-15 typed decision: a faster model answer is applied only when eligible', () => {
  const policy = { enabled: true, threshold: 0.8, equivalenceMargin: 0.05 };
  const result = (value, confidence, extra = {}) => ({ status: 'accepted', contractVersion: 'c1', observedModel: 'm1', answers: [{ decisionKey: 'k', validationStatus: 'valid', value, confidence, ...extra }] });

  // V5-15 #266 #267
  it('an eligible answer is applied and the receipt names its source and the checks it passed', () => {
    const r = decideAcceptance({ decisionKey: 'k', deterministicValue: 'safe', candidates: ['safe', 'fast'], result: result('fast', 0.9), policy, guard: () => true, ownerPreference: false });
    expect(r).toMatchObject({ applied: true, value: 'fast' });
    expect(r.receipt.eligibility).toEqual({ source: 'model', inCandidates: true, confidenceAtLeast: 0.8, guard: 'passed' });
  });

  // V5-15 #67 #262
  it('a guard-blocked answer keeps the deterministic value even at full confidence', () => {
    const r = decideAcceptance({ decisionKey: 'k', deterministicValue: 'safe', candidates: ['safe', 'fast'], result: result('fast', 1), policy, guard: (v) => v !== 'fast', ownerPreference: false });
    expect(r).toMatchObject({ applied: false, value: 'safe', reason: 'guard-blocked' });
  });

  // V5-15 #63 #274
  it('options are judged on the same candidate list: an excluded or off-list option keeps the baseline usable', () => {
    const off = decideAcceptance({ decisionKey: 'k', deterministicValue: 'safe', candidates: ['safe', 'fast'], result: result('other', 0.99), policy, ownerPreference: false });
    const excl = decideAcceptance({ decisionKey: 'k', deterministicValue: 'safe', candidates: ['safe', 'fast'], result: result('fast', 0.99), policy, excluded: ['fast'], ownerPreference: false });
    expect([off.reason, excl.reason]).toEqual(['off-candidate', 'off-candidate']);
    expect([off.value, excl.value]).toEqual(['safe', 'safe']);
  });

  // V5-15 #269 #273
  it('an unavailable or uncalibrated answer stays open as a typed fallback, never an applied result', () => {
    const un = decideAcceptance({ decisionKey: 'k', deterministicValue: 'safe', candidates: ['safe'], result: { status: 'timeout' }, policy });
    const uc = decideAcceptance({ decisionKey: 'k', deterministicValue: 'safe', candidates: ['safe', 'fast'], result: result('fast', undefined, { calibration: 'uncalibrated', probabilities: { fast: 0.97 } }), policy, ownerPreference: false });
    expect(un).toMatchObject({ applied: false, reason: 'unavailable', value: 'safe' });
    expect(uc).toMatchObject({ applied: false, reason: 'uncalibrated' });
    expect(uc.receipt.confidence).toBe(0.97);
  });

  // V5-15 #276
  it('the receipt captures the contract and observed model, or UNKNOWN when not observable', () => {
    const r = decideAcceptance({ decisionKey: 'k', deterministicValue: 'safe', candidates: ['safe', 'fast'], result: result('fast', 0.95), policy, ownerPreference: false });
    expect(r.receipt).toMatchObject({ contractVersion: 'c1', observedModel: 'm1', previousValue: 'safe', appliedValue: 'fast', threshold: 0.8 });
    const n = decideAcceptance({ decisionKey: 'k', deterministicValue: 'safe', candidates: ['safe', 'fast'], result: { status: 'accepted', answers: [{ decisionKey: 'k', validationStatus: 'valid', value: 'fast', confidence: 0.95 }] }, policy, ownerPreference: false });
    expect(n.receipt).toMatchObject({ contractVersion: 'UNKNOWN', observedModel: 'UNKNOWN' });
  });
});
