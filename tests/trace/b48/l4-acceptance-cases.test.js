// The acceptance cases A12, A16 and A17 (docs/release/v5-acceptance-cases.md) through the installed package: real `npm pack`, install and
// update, the installed hooks with the payload Claude Code sends, a real background test process, and the same commands for Codex.
import { beforeAll, describe, expect, it } from 'vitest';
import { driveJob, driveLanes, driveReceipts } from './l4-acceptance-drive.mjs';
import { mkBase } from './l5-installed.js';
import { updateLab, world } from './l5-update.js';

const at = {}; const NO_RUN = expect.stringContaining('refused: no passing run of `npm test` is recorded'); const REASON = 'orchestration.director.engine must be one of: claude-code, codex, omp';
beforeAll(async () => {
  const P = '@ngockhoale/ukit'; const base = mkBase('acc'); const lab = await updateLab(base);
  try { lab.reg.published[P] = [lab.old]; const w = await world(lab, 'm'); lab.reg.published[P] = [lab.old, lab.next]; at.lanes = await driveLanes(w); } finally { lab.reg.close(); }
  at.good = await driveJob(base, lab.cand, 'good'); at.bad = await driveJob(base, lab.cand, 'bad', { good: false }); at.moved = await driveJob(base, lab.cand, 'moved', { moved: true }); at.two = driveReceipts(base, lab.cand);
}, 900_000);

describe('A16 a background result after an interruption', () => {
  it('V5-08:422 V5-19:422 A16 the resumed and a second session follow the same running job, and nothing counts as its result before it ends', () => {
    for (const r of [at.good, at.bad]) {
      expect([r.pre, r.started, r.during.alive, r.during.ends]).toEqual([[], true, true, []]); expect([r.sameMission, r.other.same]).toEqual([true, true]); expect(r.resumed).toContain(r.mission);
      for (const j of [r.during.jobs, r.other.jobs]) expect(j).toMatchObject({ exit: 0, out: expect.stringMatching(/bjob1.*running/s) }); expect(r.during.claim).toMatchObject({ exit: 1, out: NO_RUN }); expect(r.beforeNotice.receipts.filter((x) => x.completion)).toEqual([]); // the output file alone is no word of the host
    }
  });
  it('V5-08:422 V5-19:422 A16 the real exit is recorded once for the right task and candidate, however often the notice and the output come again', () => {
    const done = (r) => r.receipts.map((l) => l.filter((x) => x.completion)); const r = at.good; expect([r.exit, r.runs]).toEqual([0, 1]); expect(r.ends[1]).toEqual(r.ends[0]); expect(r.ends[0].map((e) => [e.kind, e.status ?? e.outcome])).toEqual(expect.arrayContaining([['goal.job.end', 'completed'], ['job.end', 'success']])); expect(r.ends[0]).toHaveLength(2);
    for (const l of done(r)) expect(l).toEqual([{ command: 'npm test', success: true, exitCode: 0, launch: null, completion: 'bjob1', verdict: 'test-verified' }]);
    expect(r.settled.claim.exit).toBe(0); expect(r.settled.evidence.at(-1)).toMatchObject({ kind: 'test', ref: 'npm test', taskId: 'T-1', reqId: 'R-1', missionId: r.mission, candidate: { head: r.head }, runBound: { exitCode: 0, via: 'ledger:job-a' }, status: 'passed' }); expect(r.after).toEqual({ verdict: 'closable', rows: [['R-1', 'satisfied']] });
  });
  it('V5-08:422 V5-19:422 A16 a job that failed closes nothing, also not through a success that was claimed while it still ran', () => {
    const r = at.bad; expect([r.exit, r.runs]).toEqual([1, 1]); expect(r.during.byJob.exit).toBe(0); expect(r.ends[0].map((e) => [e.kind, e.status ?? e.outcome])).toEqual(expect.arrayContaining([['goal.job.end', 'failed'], ['job.end', 'failure']])); expect(r.receipts[1].filter((x) => x.completion)).toMatchObject([{ success: false, exitCode: 1, verdict: 'failed' }]);
    expect(r.settled.claim).toMatchObject({ exit: 1, out: NO_RUN }); expect([r.settled.closure, r.after.verdict, r.after.rows]).toEqual(['not-closable', 'not-closable', [['R-1', 'unverified']]]);
  });
});

describe('A17 a receipt of something else', () => {
  it('V5-08:422 V5-19:422 A17 a late success of the older source leaves the new candidate open until it is tested itself', () => {
    const r = at.moved; expect(r.exit).toBe(0); expect(r.receipts[1].filter((x) => x.completion)).toMatchObject([{ success: true, exitCode: 0, completion: 'bjob1' }]); // the result stays with its job
    expect(r.settled.claim).toMatchObject({ exit: 1, out: NO_RUN }); expect(r.after).toEqual({ verdict: 'not-closable', rows: [['R-1', 'stale']] }); expect(r.fresh).toMatchObject({ claim: { exit: 0 }, closure: 'closable' });
  });
  it('V5-08:422 V5-19:422 A17 a success of another task does not close this one, and still counts for its own', () => {
    const r = at.two; expect(r.launched).toEqual([]); expect(r.foreign).toMatchObject({ exit: 1, out: expect.stringContaining('no passing run of `npm run test:mul`') }); expect(r.afterForeign).toEqual(['not-closable', 'unverified', 'unverified']); expect(r.afterSum).toEqual(['not-closable', 'satisfied', 'unverified']);
    expect(r.jobs.find((e) => e.kind === 'dispatch').data).toMatchObject({ toolUseId: 'd1', taskId: 'T-1', taskNamed: true }); expect(r.own.exit).toBe(0); expect(r.proven[2]).toBe('satisfied');
  });
  it('V5-08:422 A17 a check that passed before the owner changed the request is asked for again', () => {
    const r = at.two; expect([r.proven[2], r.revised[2], r.renewed[2]]).toEqual(['satisfied', 'unverified', 'satisfied']); const revs = r.evidence[1][2].filter((e) => e.kind === 'test').map((e) => e.taskRevision); expect(revs).toEqual([1, 2]); expect(r.tasks[1].revisedBy).toBe('P-3');
  });
  it('V5-08:422 the passing test that Claude Code reports without an exit number counts for the source it ran on and for no later one', () => {
    expect(at.two.sumTest).toMatchObject({ exit: 0, out: expect.stringContaining('verified AC-1 by test npm run test:sum') }); expect(at.two.sumOld).toMatchObject({ exit: 1, out: expect.stringContaining('refused: no passing run of `npm run test:sum`') });
  });
});

describe('A12 lanes across an update', () => {
  it('V5-11:422 A12 the lane an owner saved and the default lanes route after the update as before it, on Claude Code, Codex and omp', () => {
    const l = at.lanes; expect([l.from, l.update, new Set(l.installed).size, l.installed[0] === l.to, l.to === l.from]).toEqual(['4.90.0', [0, 0, 0], 1, true, false]);
    for (const n of ['owner', 'plain']) { const [b, a] = [l.before[n], l.after[n]]; expect(a.setting).toEqual(b.setting); expect(a.omp).toBe(b.omp); expect(a.denied).toEqual([]); expect(a.claude).toMatchObject({ host: 'claude', tier: 'code', lane: b.claude.lane }); expect(a.codex.exit).toBe(0); expect(a.codexSent).toMatchObject({ host: 'codex', tier: 'code', lane: b.codexSent.lane }); expect(a.doctor.code).toBe(0); expect(a.status.find((x) => x.startsWith('Worker lanes'))).toBe(b.status.find((x) => x.startsWith('Worker lanes'))); }
    expect(l.after.owner.setting.code).toMatchObject({ claudeModel: 'owner-code-model', genericModel: 'owner-generic-model' }); expect(l.after.owner.omp).toBe('owner-omp-model'); expect(l.after.owner.status.join('\n')).toContain('code owner-code-model|owner-generic-model|default'); expect([l.after.owner.asked, l.after.plain.asked]).toEqual(['code', null]); // the saved name is known as the code lane only where it was saved
  });
  it('V5-11:422 A12 a setting that is not valid is kept, named with its valid values and never used, until the owner corrects it', () => {
    const { broken } = at.lanes.after; expect(broken.setting.engine).toBe('nonsense-engine'); expect(broken.status.join('\n')).toContain(REASON); expect(broken.doctor.code).toBe(1); expect(broken.doctor.lines.join('\n')).toContain(REASON);
    if (broken.denied.length) expect(broken.denied.join('\n')).toContain(REASON); else expect(broken.claude).toMatchObject({ tier: 'code', director: { engine: 'claude-code' } }); expect(JSON.stringify([broken.claude, broken.codexSent])).not.toContain('nonsense');
    const c = at.lanes.corrected; expect([c.denied, c.doctor.code, c.codex.exit]).toEqual([[], 0, 0]); expect(c.status.join('\n')).not.toContain('must be one of'); expect(c.claude).toMatchObject({ tier: 'code' });
  });
});
