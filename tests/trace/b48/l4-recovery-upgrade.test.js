// V5-08, lane 4: the ordinary `ukit update` from an older version while one task is in the middle of its work and another is stopped, in projects
// whose owner changed settings and added a guard of his own. Local registry, real job, real remote.
import { beforeAll, describe, expect, it } from 'vitest';
import { driveOwned } from './l4-recovery-drive.mjs';
import { mkBase } from './l5-installed.js';
import { updateLab, world } from './l5-update.js';

let at; let up;
beforeAll(async () => { const lab = await updateLab(mkBase('upg')); try { const P = '@ngockhoale/ukit'; lab.reg.published[P] = [lab.old]; const w = await world(lab, 'm'); lab.reg.published[P] = [lab.old, lab.next]; at = await driveOwned(lab, w); up = at.up; } finally { lab.reg.close(); } }, 900_000);

describe('V5-08 update with unfinished work', () => {
  it('V5-08:211 V5-08:089 settings, rules, a Skill and a guard of the owner still work after the update', () => {
    expect(at.before).toEqual({ env: 'careful', allow: true, guard: [['owner guard: no deploy'], []], codex: ['owner-tool'], omp: 'owner-model', skill: true, rule: true }); expect(at.after).toEqual(at.before);
    expect([up.setting, up.effective.maxRounds, up.ownerLine]).toEqual([7, 7, true]); expect(at.install).toBe(0); expect([up.from, at.version === up.from]).toEqual(['4.90.0', false]);
  });

  it('V5-08:239 tasks, proof, open effects and STOP written by the older version are read as they were', () => {
    expect(up.update).toEqual([0, 0]); expect(up.projects).toEqual([up.to, up.to]); expect(up.to).not.toBe(up.from); expect(up.untouched).toEqual([true, true]); expect(up.after).toEqual(up.before); expect(up.before[0].rows).toContainEqual(['R-2', 'satisfied']); expect(up.before[1].stop).toEqual({ promptId: 'P-2' });
    expect(up.bMission).toBe(up.mission); expect(at.missionAfter).toBe(at.mission);
  });

  it('V5-08:298 an effect begun before the update is looked up at its destination afterwards and not done twice', () => {
    expect(up.before[0].openIntents).toEqual(['P-1']); expect(up.repeat).toMatchObject({ exit: 1, out: expect.stringContaining('unreconciled-intent') }); expect(up.reconcile).toMatch(/P-1 .*it SHOWS the effect \(origin has refs\/tags\/v1\.0\.1/); expect(up.settle.exit).toBe(0); expect(up.pushes).toEqual(['v1.0.1']);
    expect(at.repeat).toMatchObject({ exit: 1, out: expect.stringContaining('unreconciled-intent') }); expect(at.reconcile).toMatch(/D1 \(sh deploy\.sh\) has an intent but no receipt -> check staging/); expect([at.receipt.exit, at.retry.exit]).toEqual([0, 0]); // looked at, not there: may be tried again
  });

  it('V5-08:416 the lease, the job and the STOP keep their owner, project and task across the update', () => {
    expect(up.fenced).toMatchObject({ exit: 1, out: expect.stringContaining('controller-held') }); expect(up.takeover.out).toContain('generation 2, took over'); expect(up.jobAlive).toBe(true); expect(up.jobs.out).toContain(`job soak (started by session session-a) running pid=${up.pid} liveness=alive`);
    expect(up.halted).not.toBe(up.mission); const [dispatch, intent, guard] = up.stopped; expect(dispatch[0]).toContain('Owner STOP is in effect'); for (const r of [intent, guard]) expect(r).toMatchObject({ exit: 1, out: expect.stringMatching(/owner STOP is in effect/) }); expect(up.haltedPushes).toEqual([]);
  });

  it('V5-08:418 the update proves nothing it did not check: every requirement keeps its own state and what is still missing', () => {
    expect(up.after[0].rows).toEqual([['R-1', 'unverified'], ['R-2', 'satisfied'], ['R-3', 'unverified'], ['R-4', 'unverified']]); expect(up.after[1].rows.every(([, v]) => v === 'unverified')).toBe(true); expect(up.after[0].reqs[1]).toBe('R-2 Add sum(a, b) to src/sum.js and prove it with npm run test:sum');
  });
});
