// @test-size small
// Lane C family 11: a permission grant and a job effect count only when their recorded scope covers the exact request (1 case).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import {
  setPlan, setCandidate, grantRelease, startJob, endJob, readPlan, publishDecision, explainMissing,
} from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const evs = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const GRANT = ['release-grant'];

describe('family 11: case selection and result scope', () => {
  it('[V5-09:378] permission and effect scope is verified only by a result whose real case selection and scope cover it', async () => {
    const c = await setup('s1');
    await setPlan({ ...lib(c), objective: 'ship export', milestones: [{ id: 'M1', title: 'impl' }] });
    await setCandidate({ ...lib(c), id: 'c1', version: '1.0.0' });

    // Permission scope: one grant for publish@1.0.0 on candidate c1, stored as a structured record.
    expect((await grantRelease({ ...lib(c), version: '1.0.0', by: 'owner' })).ok).not.toBe(false);
    expect(evs(c, 'evidence.add').map((e) => e.data).filter((d) => d.kind === 'release-grant').map((d) => d.ref)).toEqual(['publish@1.0.0']);
    expect(plan(c).evidence.find((x) => x.kind === 'release-grant')).toMatchObject({ ref: 'publish@1.0.0', candidate: 'c1', ok: true });
    // Not covered: another version and another channel. Both are refused with the reason naming the actual grant.
    expect(publishDecision(plan(c), { version: '2.0.0', requiredEvidence: GRANT })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    expect(explainMissing(plan(c), { version: '2.0.0', requiredEvidence: GRANT })).toEqual(['release-grant: granted for publish@1.0.0, not publish@2.0.0']);
    expect(publishDecision(plan(c), { version: '1.0.0', channel: 'next', requiredEvidence: GRANT }).decision).toBe('not-eligible');
    expect(explainMissing(plan(c), { version: '1.0.0', channel: 'next', requiredEvidence: GRANT })).toEqual(['release-grant: granted for publish@1.0.0, not publish@1.0.0#next']);
    // Covered exactly: same version, default channel, same candidate.
    expect(publishDecision(plan(c), { version: '1.0.0', requiredEvidence: GRANT })).toEqual({ decision: 'eligible', missing: [] });

    // Effect scope: a success whose executed scope differs from the requested one is finalized as a failure with both scopes.
    await startJob({ ...lib(c), jobId: 'j-out', kind: 'test', key: 'out', scope: 'tests/mission' });
    expect(await endJob({ ...lib(c), jobId: 'j-out', outcome: 'success', scope: 'tests/other', ref: 'out.log' }))
      .toMatchObject({ outcome: 'failure', scopeMismatch: { requested: 'tests/mission', executed: 'tests/other' } });
    // An unscoped success is kept but marked unknown, never as the requested scope.
    await startJob({ ...lib(c), jobId: 'j-none', kind: 'test', key: 'none', scope: 'tests/mission' });
    await endJob({ ...lib(c), jobId: 'j-none', outcome: 'success', ref: 'none.log' });
    // The exact scope is the only success that carries the requested scope.
    await startJob({ ...lib(c), jobId: 'j-ok', kind: 'test', key: 'ok', scope: 'tests/mission' });
    await endJob({ ...lib(c), jobId: 'j-ok', outcome: 'success', scope: 'tests/mission', ref: 'ok.log' });
    const okEnd = evs(c, 'job.end').find((e) => e.data.jobId === 'j-ok').data;
    expect(okEnd).toMatchObject({ outcome: 'success', ref: 'ok.log' });
    expect(okEnd.scopeMismatch).toBeUndefined();
    const jobs = Object.fromEntries(plan(c).jobs.map((j) => [j.jobId, j]));
    expect(jobs['j-out'].status).toBe('failure');
    expect(jobs['j-none']).toMatchObject({ status: 'success', executedScope: 'unknown' });
    expect(jobs['j-ok'].status).toBe('success');
    expect(jobs['j-ok'].executedScope).not.toBe('unknown');

    // The grant stays bound to its candidate: a new candidate needs a new grant, and the reason names both candidates.
    await setCandidate({ ...lib(c), id: 'c2', version: '1.0.0' });
    expect(publishDecision(plan(c), { version: '1.0.0', requiredEvidence: GRANT }).decision).toBe('not-eligible');
    expect(explainMissing(plan(c), { version: '1.0.0', requiredEvidence: GRANT })).toEqual(['release-grant: bound to superseded candidate c1, current is c2']);
  });
});
