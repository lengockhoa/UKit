// V5-08, lane 4: reservation, effect and receipt of an operation on the packed, installed package. The remote's own hook logs every push,
// so "did not happen twice" is read from the remote and not from UKit.
import { beforeAll, describe, expect, it } from 'vitest';
import { driveOperations, drivePlanless } from './l4-recovery-drive.mjs';
import { mkBase, packPrefix } from './l5-installed.js';

let at; let free;
beforeAll(() => { const base = mkBase('opers'); const prefix = packPrefix(base); at = driveOperations(base, prefix); free = drivePlanless(base, prefix); }, 600_000);
const m = (id) => at.final.find((x) => x.id === id);

describe('V5-08 operations on the installed package', () => {
  it('V5-08:081 V5-08:088 V5-08:091 V5-08:294 V5-08:295 every kind of input to intent and receipt has one answer, and only the accepted ones change the record', () => {
    expect(at.table.map(([n, exit, out]) => [n, exit, out.match(/\(([^)]*)\)\.(?: [^\n]*)?\s*$/)?.[1] ?? 'recorded'])).toEqual([
      ['no id', 1, 'invalid'], ['no action', 1, 'invalid'], ['receipt without intent', 1, 'unknown-mutation'], ['intent', 0, 'recorded'], ['intent again', 1, 'unreconciled-intent'], ['unknown outcome', 1, 'invalid'],
      ['failure', 0, 'recorded'], ['success after failure', 1, 'already-failure'], ['new attempt', 0, 'recorded'], ['success', 0, 'recorded'], ['done already', 1, 'already-done']]);
    // reserved: open, with nothing at the remote yet; settled: the result and who confirmed it; the failure in between cost one attempt
    expect(at.pending).toHaveLength(1); expect(at.pending[0]).toMatchObject({ id: 'T1', action: 'git push origin tag v1.0.1', target: 'origin', status: 'unknown', attempt: 1 }); expect(at.pending[0].ref ?? '').toBe(''); expect(at.pushed).toBe(0);
    expect(at.done).toHaveLength(1); expect(at.done[0]).toMatchObject({ id: 'T1', status: 'success', attempt: 2, ref: 'origin accepted v1.0.1', receiptBy: { session: 'ops-1' } }); expect(at.done[0].endedAt).toBeGreaterThanOrEqual(at.done[0].ts);
  });

  it('V5-08:092 V5-08:290 an operation that is done is not reserved again after the source moved on; the remote took each tag once', () => {
    expect(at.doneMoved).toMatchObject({ exit: 1, out: expect.stringContaining('already-done') }); expect(at.head2).not.toBe(at.head); expect(at.setMoved.exit).toBe(0); expect(at.pushes).toEqual(['v1.0.1', 'v1.0.2']);
  });

  it('V5-08:291 an open operation is reassessed once the candidate it was meant for is no longer the current one', () => {
    expect(at.unobservable).not.toMatch(/HEAD moved|superseded/); expect(at.moved).toContain('candidate changed'); expect(at.moved).toMatch(/T2 .*HEAD moved since the intent/); expect(at.repeatMoved).toMatchObject({ exit: 1, out: expect.stringContaining('unreconciled-intent') });
    expect(at.seen).toMatch(/T2 .*intent made on superseded candidate .*reassess before relying on it/); expect(at.seen).not.toMatch(/T3 .*superseded/);
  });

  it('V5-08:095 V5-08:293 what this machine cannot look at is said to be unknown, with the place to look and the answer to give', () => {
    for (const text of [at.unobservable, at.seen]) { const l = text.split('\n').find((x) => x.includes('mutation T2')); expect(l).toContain('check staging for deploy the site to staging; run ukit mission plan receipt T2 success|absent'); expect(l).not.toMatch(/SHOWS|does NOT show/); }
    expect(at.seen).toMatch(/T3 .*destination consulted: it SHOWS the effect \(origin has refs\/tags\/v1\.0\.2/);
    const t3 = at.unreachable.split('\n').find((x) => x.includes('mutation T3')); expect(t3).toContain('check origin'); expect(t3).not.toMatch(/SHOWS|does NOT show/); // the same tag, now with the remote out of reach
  });

  it('V5-08:098 V5-08:300 every operation keeps the source revision it was begun on, under the task and the plan of the owner', () => {
    expect([m('T1'), m('T2'), m('T3')].map((x) => [x.candidate, x.head, x.target])).toEqual([[at.head, at.head, 'origin'], [at.head, at.head, 'staging'], [at.head2, at.head2, 'origin']]);
    expect(at.restore).toContain(`[mission ${at.mission}] objective P-1: Release work for this project`); expect(at.restore).toContain('3. Push the tags v1.0.1, v1.0.2 and v1.0.3 to origin, each exactly once'); expect(at.restore).toContain('PLAN r1: release work'); expect(at.restore).toContain(`main@${at.head2.slice(0, 7)}`);
  });

  it('V5-08 a release gate written as an object keeps its id: the plan lists it and the guard names it', () => {
    expect(at.gates).toEqual(['owner-smoke', 'review']); expect(at.guard).toMatchObject({ exit: 1, out: expect.stringContaining('missing: owner-smoke, review') });
  });
});

describe('V5-08 an effect of a task without a plan', () => {
  it('V5-08 the open effect is shown to the next session, looked up at the remote and settled once', () => {
    expect(free.intent.exit).toBe(0); expect(free.restore).toContain('reconcile E1 (git push origin tag v1.0.1) against the real target'); expect(free.repeat).toMatchObject({ exit: 1, out: expect.stringContaining('unreconciled-intent') });
    expect(free.reconcile).toMatch(/mutation E1 .*it SHOWS the effect \(origin has refs\/tags\/v1\.0\.1/); expect(free.receipt.exit).toBe(0); expect(free.settled).toContain('reconciled, no mismatch'); expect(free.done).toMatchObject({ exit: 1, out: expect.stringContaining('already-done') }); expect(free.pushes).toEqual(['v1.0.1']);
  });

  it('V5-08 it adds no release gate of its own, and a plan set later takes the settled effect over', () => {
    expect(free.guard.map((r) => r.exit)).toEqual([0, 0]); expect(free.set.exit).toBe(0); expect(free.kept).toEqual([['E1', 'success', 'origin shows v1.0.1']]); expect(free.guardSet).toMatchObject({ exit: 1, out: expect.stringContaining('release gate unmet') });
  });
});
