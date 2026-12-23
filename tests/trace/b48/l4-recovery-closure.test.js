// V5-08, lane 4: the way of one owner task from open to closed on the packed, installed package, across two sessions. The check scripts write a
// line for every real run, the remote logs every push: neither a plan, a log nor a repeated sentence may close anything.
import { beforeAll, describe, expect, it } from 'vitest';
import { driveClosure } from './l4-recovery-drive.mjs';
import { mkBase, packPrefix } from './l5-installed.js';

let at; let step;
beforeAll(() => { const base = mkBase('close'); at = driveClosure(base, packPrefix(base)); step = Object.fromEntries(at.steps.map((s) => [s.name, s])); }, 600_000);
const open = (s) => Object.entries(s.rows).filter(([, v]) => v !== 'satisfied').map(([k]) => k);

describe('V5-08 from open to closed on the installed package', () => {
  it('V5-08:258 a finished plan, a handoff text, a prediction and a check that never ran prove nothing', () => {
    for (const n of ['plan and handoff say done', 'a prediction', 'a test that never ran']) { expect(step[n]).toMatchObject({ verdict: 'not-closable', exit: 1, runs: 0 }); expect(open(step[n])).toEqual(['R-1', 'R-2', 'R-3', 'R-4']); }
    expect(step['a test that never ran']).toMatchObject({ exitOfStep: 1, out: expect.stringContaining('no passing run of `npm run test:sum` is recorded') }); expect(at.handoff.out).toContain('it is not evidence'); expect(at.restoreEnd).toMatch(/HYPOTHESIS \(unverified, source docs\/handoff\.md\).*every test passes/);
  });

  it('V5-08:421 V5-08:439 each requirement closes on its own proof, the task closes on the last one', () => {
    expect(['sum proven', 'mul proven', 'tags proven', 'whole project proven'].map((n) => [open(step[n]).join(), step[n].exit])).toEqual([['R-1,R-3,R-4', 1], ['R-1,R-4', 1], ['R-1', 1], ['', 0]]);
    expect(at.pushes).toEqual(['v1.0.1', 'v1.0.2', 'v1.0.3']); expect(at.close).toMatchObject({ exit: 0, out: expect.stringContaining('closable (4/4') }); expect(at.afterClose).toContain('mission complete: yes'); expect(at.results.audit.every((r) => r.promptId === 'P-1' && r.results.length)).toBe(true);
  });

  it('V5-08:097 V5-08:438 the next session keeps valid proof without running a check again and gets the same task back', () => {
    expect(at.reused).toMatchObject({ verdict: 'closable', runs: step['whole project proven'].runs, exit: 0 }); expect(at.reused.restore).toContain(`[mission ${at.mission}]`); for (const [id, text] of at.reqs) expect(at.reused.restore).toContain(`- ${id} (P-1) [active] ${text}`);
  });

  it('V5-08:255 a change reopens its own proof and that of the whole, and the whole stays open until it is checked again itself', () => {
    expect(['mul broken', 'mul checked while broken', 'mul repaired, not checked', 'mul checked again', 'whole project checked again'].map((n) => [open(step[n]).join(), step[n].exitOfStep, step[n].runs])).toEqual([['R-1,R-3', null, 2], ['R-1,R-3', 1, 3], ['R-1,R-3', null, 3], ['R-1', 0, 4], ['', 0, 4]]);
    expect(step['mul broken'].stale).toEqual([{ id: 'R-1', files: ['src/mul.js'] }, { id: 'R-3', files: ['src/mul.js'] }]); expect(step['mul checked again'].exit).toBe(1);
  });
});
