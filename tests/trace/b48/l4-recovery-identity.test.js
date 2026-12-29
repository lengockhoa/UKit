// V5-08, lane 4: which task, project, checkout, worker and session a claim belongs to, state kept by an older version, hosts that report less,
// and an owner STOP lifted by the owner while the source moved on. Packed, installed package.
import { beforeAll, describe, expect, it } from 'vitest';
import { driveIdentity, driveOlder, driveResume } from './l4-recovery-drive.mjs';
import { mkBase, packPrefix } from './l5-installed.js';

let at; let old; let res;
beforeAll(() => { const base = mkBase('ident'); const prefix = packPrefix(base); at = driveIdentity(base, prefix); old = driveOlder(base, prefix); res = driveResume(base, prefix); }, 900_000);
const refused = (r, text) => expect(r).toMatchObject({ exit: 1, out: expect.stringContaining(text) });

describe('V5-08 task, project and checkout on the installed package', () => {
  it('V5-08:189 V5-08:398 the lease names task, project and checkout, survives a takeover with its predecessor, and every try is on record', () => {
    refused(at.wrongProject, 'identity-mismatch: project'); refused(at.wrongTask, 'identity-mismatch: task'); expect(at.noLease.out).toContain('no controller lease');
    expect(at.status.out).toContain(`claim task ${at.mission}, project ${at.root}; granted on main@${at.head}`); expect(at.takenStatus.out).toContain('controller two generation 2 active');
    const claim = { task: at.mission, project: at.root }; expect(at.lease[0]).toMatchObject({ owner: 'one', generation: 1, claim, source: { branch: 'main', head: expect.stringMatching(new RegExp(`^${at.head}`)) } }); expect(at.lease[1]).toMatchObject({ owner: 'two', generation: 2, claim, previous: { owner: 'one', generation: 1, claim } });
    const seen = at.events.filter((e) => /^controller acquire/.test(e.data.command)).map((e) => [e.session, e.data.status, e.data.exitCode]); expect(seen).toEqual([['one', 'refused', 1], ['one', 'refused', 1], ['one', 'ok', 0], ['two', 'refused', 1], ['two', 'ok', 0]]);
    expect(at.events[0].data.detail).toContain('identity-mismatch'); expect(at.events.find((e) => e.session === 'two' && e.data.status === 'ok').data.detail).toContain('generation 2, took over');
  });

  it('V5-08:200 the next caller gets the lease or the exact reason, and the one before can neither renew nor release it', () => {
    refused(at.steered[1], 'controller-held'); refused(at.steered[2], 'held by one generation 1'); expect(at.taken).toMatchObject({ exit: 0, out: expect.stringContaining('generation 2, took over') }); refused(at.renewOld, 'not-holder'); refused(at.releaseOld, 'not-holder'); expect(at.release.exit).toBe(0);
  });

  it('V5-08:129 V5-08:160 V5-08:190 V5-08:191 a worker result counts with its job, checkout and session; one from a foreign checkout does not; only the controller records', () => {
    const [own, foreign] = at.evidence; expect(own).toMatchObject({ jobId: 'w1', worktree: at.wt, reqId: 'R-2', taskRevision: 1, missionId: at.mission, candidate: { head: expect.stringMatching(new RegExp(`^${at.head}`)) }, producer: { session: expect.stringMatching(/^[0-9a-f]{12}$/), generation: 1 } }); expect(own.evidenceOwner).toBe(own.producer.session);
    expect(foreign.worktree).not.toBe(at.wt); expect([at.foreignRows['R-2'], at.foreignRows['R-3']]).toEqual(['satisfied', 'unverified']); expect(at.steered[0]).toBe(at.mission);
    expect(at.otherSame[0]).not.toBe(at.mission); expect(at.otherSame.slice(1)).toMatchObject(['not-closable', { exit: 0, out: expect.stringContaining('no controller lease') }]); // same session id, other project
  });

  it('V5-08:188 an unchanged checkout is not described twice; a moved HEAD is described in full again', () => {
    const [first, same, moved] = at.restores; expect(first).toContain('objective P-1'); expect(same).toContain('context unchanged since last restore'); expect(same).not.toContain('objective P-1'); expect(moved).toContain('objective P-1'); expect(moved).not.toContain('context unchanged since last restore'); expect(same.length).toBeLessThan(first.length); expect(at.compacted).toContain('objective P-1'); expect(at.compacted).not.toContain('context unchanged since last restore');
    expect([at.rows['R-2'], at.rows['R-3']]).toEqual(['stale', 'stale']);
  });
});

describe('V5-08 older state and hosts that report less', () => {
  it('V5-08:117 proof written before revisions were recorded stays valid until its requirement is changed, then it has to be produced again', () => {
    expect(old.stripped).toEqual([false, false]); expect(old.legacy.rows).toEqual(old.before.rows); expect(old.before.rows).toMatchObject({ 'R-2': 'satisfied', 'R-3': 'satisfied' });
    expect(old.steered.map((r) => [r.rows['R-1'], r.rows['R-2']])).toEqual([['satisfied', 'satisfied'], ['satisfied', 'satisfied'], ['unverified', 'satisfied'], ['satisfied', 'satisfied'], ['stale', 'satisfied']]); expect(old.steered[4].stale).toMatchObject([{ id: 'R-1', reason: 'revision-unknown' }]); expect(old.revisions[0]).toEqual(['T-1', 2]);
  });

  it('V5-08:156 a session without hooks and a project without git still see changed files; what they cannot see is called unknown', () => {
    for (const [before, after] of [old.nohooks, old.nogit.rows]) { expect(before.rows['R-3']).toBe('satisfied'); expect(after.rows['R-3']).toBe('stale'); expect(after.stale).toEqual([{ id: 'R-3', files: ['src/mul.js'] }]); }
    expect(old.nogit.evidence[0]).toMatchObject({ candidate: { head: null, dirtySha: null }, gitRev: null }); expect(old.nogit.restore).toContain('repo ?@?');
    expect(old.jobless.at(-1).out).toContain('pid=none liveness=unknown'); refused(old.codexStop[0], 'owner STOP is in effect'); refused(old.codexStop[1], 'Owner STOP is in effect');
  });
});

describe('V5-08 resume after an owner STOP', () => {
  it('V5-08:168 the resume is on record with the source at STOP and at resume; a question or an unrelated message does not lift the STOP', () => {
    refused(res.named, '(STOP P-2 was given in session r1.)'); refused(res.own, 'owner STOP is in effect'); expect(res.own.out).not.toContain('was given in session'); expect(res.read.exit).toBe(0); refused(res.stillStopped, 'owner STOP is in effect'); expect(res.after.exit).toBe(0);
    expect(res.lifted).toHaveLength(1); expect(res.lifted[0]).toMatchObject({ session: 'r2', data: { stopPromptId: 'P-2', stopSession: 'r1', resumePromptId: 'P-4', atStop: { head: res.head, branch: 'main' }, atResume: { head: res.head2, branch: 'main' }, reconcile: [`head ${res.head.slice(0, 12)} -> ${res.head2.slice(0, 12)}`] } });
  });
});
