// b48 lane 5, V5-08: one owner task that loses its session, on the packed package: takeover, three interrupted pushes, a real job that
// outlives its session, then a changed file together with a new condition. The remote's own hook and the operating system are the witnesses.
import { beforeAll, describe, expect, it } from 'vitest';
import { driveRecovery } from './l5-recovery-drive.js';
import { mkBase, packPrefix } from './l5-installed.js';

let at; let prefix;
beforeAll(async () => { const base = mkBase('recov'); prefix = packPrefix(base); at = await driveRecovery(base, prefix); }, 600_000);
const mutation = (id) => at.json.find((m) => m.id === id);
const row = (i, id) => at.drift[i].rows.find((r) => r[0] === id)?.[1];

describe('V5-08 recovery of one owner task on the installed package', () => {
  it('V5-08:001 V5-08:241 V5-08:254 compaction, a new session and a new controller keep the same task, its words and its requirements', () => {
    expect([at.afterCompact.mission, at.bMission]).toEqual([at.mission, at.mission]); expect(at.reqs).toHaveLength(4);
    for (const text of [at.afterCompact.text, at.restore]) for (const r of at.reqs) expect(text).toContain(`- ${r.replace(' ', ' (P-1) [active] ')}`);
    expect(at.takeover.out).toContain('generation 2, took over'); expect(at.restore).toContain('objective P-1: Release work for this project'); expect(at.restore).toContain('candidate'); // the accepted wording and the candidate it is about
  });

  it('V5-08:285 V5-08:281 V5-08:084 an effect that never ran, one that ran unrecorded and one recorded are each settled from the real remote', () => {
    expect(at.pushedByA).toEqual(['v1.0.2', 'v1.0.3']);
    expect(at.reconcile).toMatch(/P-W1 .*it does NOT show the effect \(origin has no refs\/tags\/v1\.0\.1\)/); expect(at.reconcile).toMatch(/P-W2 .*it SHOWS the effect \(origin has refs\/tags\/v1\.0\.2/); expect(at.reconcile).not.toContain('P-W3');
    expect(at.windows.map((w) => [w.exit, w.out.match(/\((.*)\)/)[1]])).toEqual([[1, 'unreconciled-intent'], [1, 'unreconciled-intent'], [1, 'already-done']]);
    expect(at.settle.map((r) => r.exit)).toEqual([0, 0]); expect(at.retry.exit).toBe(0); expect(at.pushes).toEqual(['v1.0.2', 'v1.0.3', 'v1.0.1']); // origin accepted every tag once
  });

  it('V5-08:292 V5-08:296 an effect without a receipt stays open and names what has to be looked at', () => {
    expect(mutation('P-W1')).toMatchObject({ status: 'unknown', attempt: 2 }); expect(at.after).toMatch(/P-W1 .*has an intent but no receipt.*check origin for git push origin tag v1\.0\.1/); expect(at.after).not.toContain('P-W2');
    expect(at.restore).toContain('reconcile P-W1 (git push origin tag v1.0.1), P-W2 (git push origin tag v1.0.2) against the real target; never replay'); expect(at.done.exit).toBe(0);
  });

  it('V5-08:090 V5-08:100 V5-08:093 each effect keeps the session, generation and candidate that began it and the one that confirmed it', () => {
    const head = at.json[0].candidate; expect(head).toMatch(/^[0-9a-f]{40}$/); for (const m of at.json) expect([m.candidate, m.head, m.target]).toEqual([head, head, 'origin']);
    expect(mutation('P-W2')).toMatchObject({ by: { session: 'session-a', generation: 1 }, receiptBy: { session: 'session-b', generation: 2 }, ref: 'origin shows v1.0.2' }); expect(mutation('P-W3').receiptBy).toEqual({ session: 'session-a', generation: 1 }); expect(mutation('P-W1').by).toEqual({ session: 'session-b', generation: 2 });
  });

  it('V5-08:321 V5-08:096 only the session that holds the lease may record, dispatch or schedule an effect; the old one is refused afterwards', () => {
    for (const r of [at.fenced.repeat, at.fenced.evidence, at.oldController]) { expect(r.exit).toBe(1); expect(r.out).toContain('controller-held'); } expect(at.fenced.dispatch[0]).toContain('only it may dispatch'); expect(at.pushesWhileFenced).toEqual(at.pushedByA);
  });

  it('V5-08:068 V5-08:099 a late worker result counts for its own requirement and only the present controller can record it', () => {
    expect(at.late.stranger).toMatchObject({ exit: 1, out: expect.stringContaining('controller-held') }); expect(at.late.controller.exit).toBe(0); expect(at.late.evidence).toHaveLength(1); expect(at.late.evidence[0]).toMatchObject({ jobId: 'd1', reqId: 'R-4', missionId: at.mission });
  });

  it('V5-08:021 the job started by the lost session is found alive once, not started again, and its real end is noticed', () => {
    expect(at.job.exit).toBe(0); expect(at.jobs.out).toContain(`job soak (started by session session-a) running pid=${at.pid} liveness=alive`); expect(at.jobStarts).toEqual([at.pid]); expect(at.jobAlive).toBe(true); expect(at.restore).toContain('- open job soak');
    expect(at.jobGone.map((j) => j.out)).toEqual([expect.stringContaining('liveness=dead'), expect.stringContaining('-> settled failed'), expect.stringMatching(/^\[UKit\] mission: job soak \(started by session session-a\) failed pid=\d+ liveness=ended$/)]);
  });

  it('V5-08:343 V5-08:341 V5-08:145 V5-08:354 V5-08:297 a changed file and a new condition reopen the proof they touch and the proof that names no files; proof bound to other files stays', () => {
    expect([row(0, 'R-2'), row(0, 'R-3'), row(0, 'R-4')]).toEqual(['satisfied', 'satisfied', 'satisfied']); expect([row(1, 'R-2'), row(1, 'R-3'), row(1, 'R-4')]).toEqual(['satisfied', 'stale', 'stale']); // R-4 rests on a job result that names no file, so it falls back to the candidate
    expect([row(2, 'R-2'), row(2, 'R-3'), row(2, 'R-5')]).toEqual(['satisfied', 'stale', 'unverified']); expect(at.driftClosure.stale).toEqual([{ id: 'R-3', files: ['src/mul.js'] }, { id: 'R-4', files: [], reason: 'candidate-changed' }]);
    expect(at.driftClosure.audit.find((r) => r.id === 'R-2').results).toEqual([{ acId: 'AC-2', kind: 'test', ref: 'npm run test:sum', taskRevision: 1 }]); expect(at.driftClosure.audit.find((r) => r.id === 'R-5').promptId).toBe('P-3');
  });

  it('V5-08:289 the reopened proof is accepted again only after the check has really run on the changed file', () => {
    expect(at.reproof.map((r) => [r.exit, r.mul])).toEqual([[1, 'stale'], [0, 'satisfied']]); expect(at.reproof[1].sum).toBe('satisfied');
  });

  it('V5-08:393 the neighbour project with the same words keeps its own task, untouched by all of this', () => { expect(at.neighbour.mission).not.toBe(at.mission); expect(at.neighbour.after).toBe(at.neighbour.before); });
});
