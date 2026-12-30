// b21 lane 3: V5-07 decision references survive a policy change (API + Codex CLI path) and stale-candidate validation
// happens at the guard right before the downstream effect.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { setPlan, setCandidate, addEvidence, recordDecision, readPlan, guardCommand, reconcile } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const A = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const st = (c) => readPlan(c.projectRoot, c.missionId);
const cli = async (c, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); const code = process.exitCode; process.exitCode = 0; return { out: lines.join('\n'), code }; };
async function planned() {
  const c = await setup('s1');
  await setPlan({ ...A(c), objective: 'ship', milestones: [{ id: 'impl', title: 'implement' }] });
  await setCandidate({ ...A(c), id: 'cand-A', version: '3.0.0' });
  return c;
}

describe('V5-07 decision references and validation point', () => {
  it('[V5-07:098] changing an existing policy decision (API and the Codex `mission plan decision` CLI) keeps its requirement, task and scope references; only an explicitly given new reference replaces one', async () => {
    const c = await planned();
    const r1 = await cli(c, 'plan', 'decision', 'D-timing', 'review', 'per', 'worker', '--task', 'T-7', '--req', 'AC-4', '--scope', 'review timing policy');
    expect(r1.code).toBe(0);
    // change the policy via CLI without restating references
    const r2 = await cli(c, 'plan', 'decision', 'D-timing', 'review', 'once', 'after', 'integration');
    expect(r2.code).toBe(0);
    let d = st(c).decisions.filter((x) => x.id === 'D-timing');
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ decision: 'review once after integration', taskId: 'T-7', reqId: 'AC-4', scope: 'review timing policy', revisedFrom: 'review per worker' });
    // a second change through the API, with a new requirement only: task and scope still retained
    await recordDecision({ ...A(c), id: 'D-timing', decision: 'review on the release candidate', reqId: 'AC-9' });
    d = st(c).decisions.find((x) => x.id === 'D-timing');
    expect(d).toMatchObject({ reqId: 'AC-9', taskId: 'T-7', scope: 'review timing policy', revisedFrom: 'review once after integration' });
    // a different decision id never inherits these references
    await recordDecision({ ...A(c), id: 'D-other', decision: 'use yarn' });
    const o = st(c).decisions.find((x) => x.id === 'D-other');
    expect(o.taskId).toBeUndefined();
    expect(o.reqId).toBeUndefined();
    expect(o.scope).toBe('');
  });

  it('[V5-07:157] stale-candidate validation happens at the publish guard right before the effect, names the targeted follow-up, and does not block unrelated effects', async () => {
    const c = await planned();
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'PASS' });
    await addEvidence({ ...A(c), kind: 'review', ref: 'APPROVED' });
    expect(guardCommand('npm publish', { st: st(c) })).toEqual({ allowed: true, kind: 'publish' });
    // candidate moves: recording it is allowed, the stale proof is refused only at the downstream publish
    expect((await setCandidate({ ...A(c), id: 'cand-B', version: '3.0.0' })).ok).not.toBe(false);
    expect(guardCommand('npm publish', { st: st(c) })).toMatchObject({ allowed: false, kind: 'publish', reason: 'release-gate', missing: ['release-verify', 'review'] });
    expect(guardCommand('git commit -m wip', { st: st(c) })).toEqual({ allowed: true, kind: 'git' });
    const g = await cli(c, 'guard', 'npm', 'publish');
    expect(g.code).toBe(1);
    expect(g.out).toMatch(/missing: release-verify, review/);
    // targeted follow-up: rerun on the new candidate; once both are re-proved on cand-B the same guard admits
    expect(reconcile(st(c), { candidate: 'cand-C' }).actions).toEqual(['ukit mission plan candidate <id> [version]: evidence and jobs bound to the old candidate become stale; rerun required verification/review']);
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'PASS on B' });
    expect(guardCommand('npm publish', { st: st(c) })).toMatchObject({ allowed: false, missing: ['review'] });
    await addEvidence({ ...A(c), kind: 'review', ref: 'APPROVED on B' });
    expect(guardCommand('npm publish', { st: st(c) })).toEqual({ allowed: true, kind: 'publish' });
  });
});
