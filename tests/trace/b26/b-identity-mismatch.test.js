// @test-size small
// Lane B family 6: a job result whose source owner or candidate does not match the queued task is recorded as a failure
// with both identities (never used as success) until a matching result reconciles it. 1 case.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, cli, setup } from './_laneB-helpers.js';
import { setPlan, readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);

describe('lane B identity mismatch before use', () => {
  it('[V5-14:168] a queued job result from another continuation owner or candidate is held as a mismatch until a matching result arrives', async () => {
    const c = setup('s1');
    const s = (...a) => cli(c.projectRoot, 's1', ...a);
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'ship', milestones: [{ id: 'A', title: 'verify' }] });
    expect((await s('plan', 'candidate', 'cand-1', '1.0.0')).exitCode).toBe(0);
    // task state + queue: two jobs queued for the current candidate, each with its continuation owner
    expect((await s('plan', 'job', 'start', 'j-review', 'review', '--owner', 'worker-a')).exitCode).toBe(0);
    expect((await s('plan', 'job', 'start', 'j-verify', 'verify', '--owner', 'worker-a')).exitCode).toBe(0);
    const job = (id) => readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === id);
    expect(job('j-review')).toMatchObject({ status: 'running', owner: 'worker-a', candidate: 'cand-1' });
    // mismatched source identity: a success delivered by another owner is not used; both owners are kept
    let r = await s('plan', 'job', 'end', 'j-review', 'success', 'rev-ok', '--owner', 'worker-b');
    expect(r.exitCode).toBe(0);
    expect(r.out).toMatch(/job j-review recorded as failure: result came from owner "worker-b", not the job owner "worker-a"/);
    expect(job('j-review')).toMatchObject({ status: 'failure', ownerMismatch: { requested: 'worker-a', executed: 'worker-b' } });
    // mismatched candidate scope: a success that ran on another candidate is not used; both candidates are kept
    r = await s('plan', 'job', 'end', 'j-verify', 'success', 'ver-ok', '--candidate', 'cand-0');
    expect(r.exitCode).toBe(0);
    expect(job('j-verify')).toMatchObject({ status: 'failure', candidateMismatch: expect.objectContaining({ executed: 'cand-0' }) });
    expect(JSON.stringify(job('j-verify').candidateMismatch)).toContain('cand-1');
    // reconcile: the job is re-queued and only the matching owner + candidate result is used as success
    // (a job id runs once; the retry of the same review counts as attempt 2 of that job)
    expect((await s('plan', 'job', 'start', 'j-review', 'review', '--owner', 'worker-a')).out).toMatch(/failed \(duplicate-job-id\)/);
    r = await s('plan', 'job', 'start', 'j-review-2', 'review', '--owner', 'worker-a');
    expect(r.out).toMatch(/job j-review-2 started \(attempt 2\)/);
    r = await s('plan', 'job', 'end', 'j-review-2', 'success', 'rev-ok-2', '--owner', 'worker-a', '--candidate', 'cand-1');
    expect(r.exitCode).toBe(0);
    expect(job('j-review-2')).toMatchObject({ status: 'success', owner: 'worker-a', candidate: 'cand-1' });
    expect(job('j-review-2').ownerMismatch).toBeUndefined();
    expect(job('j-review').status).toBe('failure');
  });
});
