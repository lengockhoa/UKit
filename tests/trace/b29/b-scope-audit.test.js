// @test-size small
// b29 lane B3 (PS row V5-15:438): the verification of the final job result — the audit the mission
// plan layer runs over scope (requested vs executed) and speed (the recorded deadline bound) — still
// includes the preserved behavior callers rely on: a success reporting a different executed scope,
// owner or command than the job was started for is recorded as a FAILURE carrying both values (never
// as success), a success without an executed scope on a scoped job is marked unverified, a matching
// result is a success with its executed scope, a replay that disagrees is kept as provenance, and the
// deadline bound is recorded on the job. Driven through the real `ukit mission plan job start|end` CLI on a
// real mission journal in a temp project. 1 case.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, missionOf, events } from '../b25/_e-helpers.js';
import { readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

const job = (root, mid, id) => readPlan(root, mid).jobs.find((j) => j.jobId === id);

describe('b29 B3: the final result verification keeps the preserved scope/owner/command behavior', () => {
  it('[V5-15-438-scope-audit] mismatched scope/owner/command successes are failures with both values, an unscoped success is unverified, a matching one succeeds, replays conflict, and the deadline bound is recorded', async () => {
    const root = mkRoot();
    const cli = cliAs(root, 's1');
    expect((await cli('capture', 'implement the export feature in src/export.js')).out).toContain('prompt captured');
    const mid = missionOf(root);
    // a real plan the jobs fold into
    fs.writeFileSync(path.join(root, 'plan.json'), JSON.stringify({ objective: 'implement the export feature', scope: 'src/export.js,tests/export', milestones: [{ id: 'm1', title: 'export works' }] }));
    expect((await cli('plan', 'set', 'plan.json')).out).toContain('mission plan: set.');
    // a scoped job carries the speed bound the audit works from (deadlineAt = start + deadline)
    const started = await cli('plan', 'job', 'start', 't1', 'build', '--scope', 'tests/export', '--owner', 'own-a', '--command', 'yarn test tests/export', '--deadline-min', '5');
    expect(started.out).toContain('job t1 started (attempt 1)');
    const st1 = job(root, mid, 't1');
    expect(st1).toMatchObject({ scope: 'tests/export', owner: 'own-a', command: 'yarn test tests/export', status: 'running' });
    expect(st1.deadlineAt).toBeGreaterThanOrEqual(st1.startedAt + 5 * 60_000);
    // scope: a success reporting a DIFFERENT executed scope is recorded as failure with both scopes
    const scoped = await cli('plan', 'job', 'end', 't1', 'success', 'done', '--scope', 'tests');
    expect(scoped.out).toContain('recorded as failure: executed scope "tests" is not the requested "tests/export"');
    expect(job(root, mid, 't1')).toMatchObject({ status: 'failure', scopeMismatch: { requested: 'tests/export', executed: 'tests' } });
    // the failure frees the work for recovery: a retry (same kind/key, new job id) is attempt 2, and the matching scope succeeds
    expect((await cli('plan', 'job', 'start', 't1r', 'build', '--scope', 'tests/export')).out).toContain('attempt 2');
    expect((await cli('plan', 'job', 'end', 't1r', 'success', 'done', '--scope', 'tests/export')).out).toContain('job t1r success');
    expect(job(root, mid, 't1r')).toMatchObject({ status: 'success', executedScope: 'tests/export' });
    // owner and command claims are verified too: each mismatch is a failure naming both values
    await cli('plan', 'job', 'start', 't2', 'build', '--owner', 'own-a');
    expect((await cli('plan', 'job', 'end', 't2', 'success', 'done', '--owner', 'own-b')).out).toContain('result came from owner "own-b", not the job owner "own-a"');
    expect(job(root, mid, 't2')).toMatchObject({ status: 'failure', ownerMismatch: { requested: 'own-a', executed: 'own-b' } });
    await cli('plan', 'job', 'start', 't3', 'build', '--command', 'yarn test tests/export');
    expect((await cli('plan', 'job', 'end', 't3', 'success', 'done', '--command', 'yarn test src/export.js')).out).toContain('result is for command "yarn test src/export.js", not the job command "yarn test tests/export"');
    expect(job(root, mid, 't3')).toMatchObject({ status: 'failure', commandMismatch: { requested: 'yarn test tests/export', executed: 'yarn test src/export.js' } });
    // a success that reports NO executed scope for a scoped job is kept but marked unverified
    await cli('plan', 'job', 'start', 't4', 'build', '--scope', 'tests/export');
    expect((await cli('plan', 'job', 'end', 't4', 'success', 'done')).out).toContain('job t4 success');
    expect(job(root, mid, 't4')).toMatchObject({ status: 'success', executedScope: 'unknown' });
    // a replayed result never ends a job twice; a replay that DISAGREES is kept as provenance
    const replay = await cli('plan', 'job', 'end', 't4', 'failure', 'later-report');
    // 54f441c65: a replay on an ended job reports the stored outcome, not the new one.
    expect(replay.out).toContain('plan: job t4 already ended as success; the later "failure" result was kept as a conflict');
    expect(job(root, mid, 't4').status).toBe('success');
    const conflict = events(root, 'job.conflict').pop();
    expect(conflict).toMatchObject({ data: { jobId: 't4', recorded: 'success', received: 'failure' } });
  });
});
