// The owner side of one goal in an installed project: waits, stop and resume, bounded continuation, proof, hand-over, added and replaced requests.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ownerDrive } from './l4-owner-turns-drive.mjs';

let o; beforeAll(() => { o = ownerDrive(); }, 600_000); afterAll(() => o?.close());
const open = (c) => c.unverified.map((x) => x.id ?? x);

describe('owner turns and work without progress, installed', () => {
  it('V5-12:162 grants, preferences and routine confirmations are counted apart', () => {
    expect(o.waits.counts).toEqual({ approval: 1, preference: 1, confirmation: 2, provider: 1 }); const by = o.waits.delayMs.byReason; expect(Object.keys(by).sort()).toEqual(['approval', 'confirmation', 'preference', 'provider']);
    const ms = (r) => o.waits.intervals.filter((x) => x.reason === r).reduce((a, x) => a + x.ms, 0); for (const r of Object.keys(by)) expect(by[r], r).toBe(ms(r)); expect(by.confirmation).toBeGreaterThan(0);
  });
  it('V5-12:171 the turn ledger the Stop hook wrote is the one the project ships, with its own schema', () => {
    const l = o.ledger; expect(l).toMatchObject({ version: 1, sessionKey: 's-idle', taskPrompt: 'Fix the total in a.js and add a regression test for it.', writeSucceeded: false, verificationSucceeded: false, receipts: [] }); expect(l.taskInstanceId).toMatch(/^task-/); expect(l.promptKey).toMatch(/^prompt-/); expect(Number.isInteger(l.noProgressCount)).toBe(true); expect(l.continuationCount).toBe(1);
  });
  it('V5-12:177 ready, waiting and stopped come from the plan, the blocker and the owner, and an idle turn is asked once only', () => {
    expect(o.ready).toEqual({ kind: 'milestone', milestone: 'M1', action: 'Start M1: fix a.js' }); expect(o.waiting).toMatchObject({ kind: 'blocked', blockers: [{ id: 'M1', cause: 'waiting for the price list' }] }); expect(o.stopped).toMatchObject({ kind: 'stopped' }); expect(o.stopped.reason).toMatch(/wait for a new owner prompt/); expect(o.stoppedCheck.ownerStop.promptId).toBe('P-2'); expect(o.stopAllowed).toMatch(/stop allowed: the owner requested STOP/); expect(o.resumed).toEqual(o.ready);
    expect(o.stops.map((x) => /"decision":"block"/.test(x))).toEqual([true, false, false, false]); expect(o.stops[1]).toMatch(/continuation cannot progress — no new receipt, evidence, operation proof or file change/); expect(o.ledger.continuationCount).toBe(1);
  });
  it('V5-12:175 the run that proved the work is the producer of its evidence, and the metrics name the same goal', () => {
    const [e] = o.evidence; expect(o.evidence).toHaveLength(1); expect(e.producer.session).toMatch(/^[0-9a-f]{12}$/); expect(e.evidenceOwner).toBe(e.producer.session); expect(e.runBound).toMatchObject({ exitCode: 0, via: 'run' }); expect(o.metrics.missionId).toBe(e.missionId); expect(o.afterPassed.audit[0].results[0]).toMatchObject({ acId: 'AC-1', ref: e.ref, taskRevision: e.taskRevision });
  });
  it('V5-12:375 the record keeps the command, who ran it and the status it ended with; a failed run is refused and named', () => {
    expect(o.evidence[0]).toMatchObject({ command: 'node ok.js', status: 'passed', files: ['a.js'] }); expect(o.evidence[0].evidenceOwner).toBeTruthy(); expect(o.failed.exit).toBe(1); expect(o.failed.out).toMatch(/`node bad\.js` exited 1 \(total is 3, wanted 6\); no evidence recorded/); expect(o.afterFailed.audit[0]).toMatchObject({ outcome: 'unverified', results: [] }); expect(o.waits.intervals.find((x) => x.id === 'w1')).toMatchObject({ reason: 'approval' });
  });
  it('V5-12:376 a receipt counts only while the result and the requested scope still match it', () => {
    const r1 = (c) => c.audit.find((x) => x.id === 'R-1').outcome; expect(r1(o.afterPassed)).toBe('satisfied'); expect(r1(o.fileMoved)).toBe('stale'); expect(o.fileMoved.requirements.satisfied).toBe(0); expect(r1(o.fileBack)).toBe('satisfied'); expect(o.afterPassed.verdict).toBe('not-closable'); expect(open(o.afterPassed)).toEqual(['R-2', 'R-3']); expect(r1(o.added)).toBe('unverified');
  });
  it('V5-12:378 the check shows which case proves which request before it says closable', () => {
    expect(o.first.audit).toEqual([{ id: 'R-1', promptId: 'P-1', outcome: 'unverified', results: [] }]); expect(o.afterPassed.audit).toEqual([{ id: 'R-1', promptId: 'P-1', outcome: 'satisfied', results: [{ acId: 'AC-1', kind: 'test', ref: 'node ok.js', taskRevision: 1 }] }, { id: 'R-2', promptId: 'P-3', outcome: 'unverified', results: [] }, { id: 'R-3', promptId: 'P-4', outcome: 'unverified', results: [] }]); // P-4: the same words from a second session are its own request and never revise T-1
  });
  it('V5-12:173 a decision is put up for a new decision when the request it served grows or is replaced', () => {
    expect(o.decided.staleDecisions).toBeUndefined(); expect(o.added.staleDecisions).toEqual([{ id: 'D1', valid: false, reasons: ['task-revised'] }]); expect(o.replaced.staleDecisions).toEqual([{ id: 'D1', valid: false, reasons: ['requirement-not-live'] }]);
  });
  it('V5-12:176 another session reads the goal, what is proved or open, the decision and the next action', () => {
    const t = o.other.out; expect(o.other.exit).toBe(0); expect(t).toMatch(/objective P-1: Fix the total in a\.js/); expect(t).toMatch(/PLAN r1: right totals/); expect(t).toMatch(/decision D1: only a\.js changes/); expect(t).toMatch(/next \(milestone\): Start M1: fix a\.js/); expect(t).toMatch(/AC-1 stale/); for (const r of ['R-1', 'R-2', 'R-3']) expect(t).toMatch(new RegExp(`- ${r} \\(P-\\d\\) \\[active\\]`));
  });
  it('V5-12:374 a goal that only mentions an earlier release has the release part recorded as not applicable, with its reason', () => {
    expect(o.historic.releaseScope).toMatchObject({ applicable: false, reason: 'historic-release-mention' }); expect(open(o.historic)).toContain(o.historic.releaseScope.requirement); expect(o.first.releaseScope).toBeUndefined();
  });
  it('an added request never retires the earlier one, in English or Vietnamese, and a real replacement still does', () => {
    expect(open(o.added)).toEqual(['R-1', 'R-2', 'R-3', 'R-4']); expect(open(o.addedVi)).toEqual(['R-1', 'R-2', 'R-3', 'R-4', 'R-5']); expect(o.r1).toMatchObject({ status: 'superseded', supersededBy: 'R-6' }); expect(open(o.replaced)).not.toContain('R-1'); expect(open(o.replaced)).toContain('R-3');
  });
});
