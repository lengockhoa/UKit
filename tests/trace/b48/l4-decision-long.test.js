// V5-03 a long task: two failed runs, one question about a deeper lane, the next worker's assignment, the way back after a pass, and
// several workers with their own files. Installed project, registered hook commands, counting stand-in for the decision CLI. Cases: 5.
import { beforeAll, describe, expect, it } from 'vitest';
import { drive, expected, misses } from './l4-decision-drive.mjs';

let t; let w;
beforeAll(() => { const o = drive('longTask', 'lanes'); t = o.longTask; w = o.lanes; }, 420000);

describe('V5-03 lanes and dependencies', () => {
  it('V5-03:144 work starts in dependency order, one file has one writer, and the number of workers is bounded', () => {
    expect(misses({ lanes: w, longTask: t }, expected('lanes', 'longTask'))).toEqual([]);
    expect(w.next.map((n) => n.milestone ?? n.kind)).toEqual(['M1', 'M2', 'M3', 'M4', 'complete']);
    expect(w.sameFile.why).toMatch(/src\/pay\.js is being written by running dispatch c1; wait for it to finish/); expect(w.sameFileLater.denied).toBe(false);
    expect(w.overCap.why).toMatch(/4 subagents already running for this task/); expect(w.report.waits.items[0]).toMatchObject({ toolUseId: 'c2', owner: 'c1', reason: 'file-conflict' });
  });
  it('V5-03:160 the lane is chosen by the router and kept in its record; workers and read-only roles add evidence and claim no file', () => {
    expect([t.before.lane, t.after.lane, t.later.lane]).toEqual(['find-cause', 'map-impact', 'find-cause']); expect(t.after.reason).toMatch(/^lane find-cause->map-impact fix-loop/);
    expect(t.route2.lease).toMatchObject({ unit: 'generation', granted: 3, baseLane: 'find-cause', toLane: 'map-impact' }); expect([w.read.files, w.design.files]).toEqual([[], []]); expect(w.code.files).toEqual(['src/pay.js']);
    expect(t.evidence.every((e) => e.producer.session && e.taskId === 'T-1' && e.runBound.exitCode === 0)).toBe(true);
  });
  it('V5-03:255 the accepted advice changed the next assignment, and the task closed only after the dependent tests ran on the result', () => {
    expect([t.run1, t.run2, t.run3, t.run4]).toEqual([1, 1, 1, 0]); expect(t.close0).toBe('not-closable'); expect(t.after.lane).not.toBe(t.before.lane);
    expect(t.verify.command).toContain('npm test --run --files src/pay.js,src/cart.js'); expect(Object.keys(t.evidence.at(-1).hashes)).toEqual(['src/pay.js', 'src/cart.js']); expect(t.close).toMatchObject({ verdict: 'closable', requirements: { total: 1, satisfied: 1 } });
  });
  it('V5-03:355 the deeper lane is asked for once, on the second failure only, and the choice does not outlive the pass', () => {
    expect([t.route0, t.route1, t.route2, t.routeAgain, t.route3].map((r) => [r.fixLoop, r.calls, r.escalatedLane])).toEqual([[0, 0, null], [1, 0, null], [2, 1, 'map-impact'], [2, 0, 'map-impact'], [0, 0, null]]);
    expect(t.calls.map((c) => c.keys)).toEqual([['route.intent-kind.v1'], ['lane.deepening.v1', 'verification.depth.v1']]); expect(t.receipts.filter((r) => /fix-loop escalate lane=map-impact depth=review-round loop=2/.test(r))).toHaveLength(1);
  });
  it('V5-03:238 ready means observable state: files free, places left, a recorded pass for the present files', () => {
    expect([w.sameFile.denied, w.otherFile.denied, w.sameFileLater.denied, w.overCap.denied]).toEqual([true, false, false, true]); expect(w.report.denied).toEqual({ total: 2, byReason: { 'file-conflict': 1, 'over-cap': 1 } });
    const e = t.evidence.at(-1); expect(e.candidate.head).toMatch(/^[0-9a-f]{40}$/); expect(e.candidate.dirtySha).toMatch(/^[0-9a-f]{12}$/); expect(e.env).toEqual({ platform: process.platform, arch: process.arch }); expect(t.close.openJobs).toEqual([]);
  });
});
