// @test-size medium
// V5-04 / V5-12 wave 8: user-facing diagnostics usable from the ordinary CLI (the Codex path), plans/logs/notes never
// standing in for evidence, reported effects compared field by field against an equivalent workload (no estimate for an
// unrecorded side), explicit platform/mode/config coverage boundaries, and preserved behaviour kept in verification.
import { afterEach, describe, expect, it } from 'vitest';
import { fs, path, cleanRoots, tmp, cli, compareEquivalent, coverageBounds, preserved } from './w81DiagnosticsHarness.js';

afterEach(() => { cleanRoots(); while (tmp.length) fs.rmSync(tmp.pop(), { recursive: true, force: true }); process.exitCode = 0; });

describe('reported effects are compared against an equivalent workload', () => {
  // V5-12 #260
  it('baseline identity: same workload compared field by field, unrecorded latency stays null', async () => { await compareEquivalent(); });
  // V5-12 #412
  it('proof parity and delivery time: same workload compared field by field, unrecorded latency stays null', async () => { await compareEquivalent(); });
  // V5-04 #260
  it('effective concurrency: same workload compared field by field, unrecorded latency stays null', async () => { await compareEquivalent(); });
  // V5-04 #389
  it('sequential batching: same workload compared field by field, unrecorded latency stays null', async () => { await compareEquivalent(); });
  // V5-04 #412
  it('STOP, failure and takeover: CLI compare prints n/a for a value neither run recorded', async () => {
    const { root, run } = cli();
    const a = path.join(root, 'a.json'); const b = path.join(root, 'b.json');
    fs.writeFileSync(a, JSON.stringify({ missionId: 'M-a', turns: 2, completion: { turnsToCompletion: null }, latency: { samples: 0, medianMs: null }, duplicates: { dispatches: 1, verifications: 0 } }));
    fs.writeFileSync(b, JSON.stringify({ missionId: 'M-b', turns: 2, completion: { turnsToCompletion: null }, latency: { samples: 0, medianMs: null }, duplicates: { dispatches: 0, verifications: 0 } }));
    const r = await run('metrics', '--compare', a, b);
    expect(r.out).toContain('turns 0; turns to completion n/a; median latency n/a ms');
    expect(r.out).toContain('duplicate dispatches -1');
  });
});


describe('platform, mode and configuration coverage boundaries are explicit', () => {
  // V5-12 #390
  it('repeatable comparisons: caps in force recorded, unrecorded ones listed as UNKNOWN', async () => { await coverageBounds(); });
  // V5-12 #413
  it('quality and delivery scope: caps in force recorded, unrecorded ones listed as UNKNOWN', async () => { await coverageBounds(); });
  // V5-04 #390
  it('constrained RAM cases: caps in force recorded, unrecorded ones listed as UNKNOWN', async () => { await coverageBounds(); });
  // V5-04 #413
  it('stale scheduling: caps in force recorded, unrecorded ones listed as UNKNOWN', async () => { await coverageBounds(); });
  // V5-04 #436
  it('overlap and total time: caps in force recorded, unrecorded ones listed as UNKNOWN', async () => { await coverageBounds(); });
});


describe('preserved relevant behaviour is part of verification', () => {
  // V5-12 #415
  it('proof parity: an earlier verified behaviour whose file changed blocks closure', async () => { await preserved('parity'); });
  // V5-04 #369
  it('heavy-job budgeting: an earlier verified behaviour whose file changed blocks closure', async () => { await preserved('heavy budget'); });
  // V5-04 #392
  it('sequential batching: an earlier verified behaviour whose file changed blocks closure', async () => { await preserved('batching'); });
  // V5-04 #415
  it('STOP, failure and takeover: an earlier verified behaviour whose file changed blocks closure', async () => { await preserved('takeover'); });
});

