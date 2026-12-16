// @test-size small
// Proves the full mission Stop gate (evaluateMissionGate) carries work through integration, verification and required delivery: milestones marked done never release it without verified AC evidence and a post-publish-verified release. 3 cases.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, planned, store, readPlan, A } from '../../mission/w161GateLoopHarness.js';
import { loadGraph, persistGraph } from '../../mission/_wp3-helpers.js';
import { recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { updateMilestone, recordRelease, intendMutation, confirmMutation, guardCommand, setCandidate, addEvidence } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { evaluateMissionGate } from '../../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

afterEach(cleanRoots);
const done = (c, id) => updateMilestone({ ...A(c), id, status: 'done' });
const gate = (c) => evaluateMissionGate({ merged: { decision: 'allow' }, projectRoot: c.projectRoot, payload: { session_id: c.sessionKey } });
const closure = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const MS = [{ id: 'INT', title: 'integrate the implementation' }, { id: 'VER', title: 'run applicable verification' }, { id: 'DEL', title: 'authorized delivery and post-publish verification' }];

// the owner's requirement (publish to npm) with one task + one AC, as the mission capture builds it
async function requirement(c, text) {
  const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
  const t = g.addTask({ reqIds: [rq.id], title: 'implement and ship', paths: ['src/a.js'] });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  await persistGraph(g, c);
  return { rq, t, ac };
}
const verify = async (c, acId, ref) => { const g = await loadGraph(c); const ok = g.recordEvidence(acId, { kind: 'test', ref }); await persistGraph(g, c); return ok; };

describe('carry-through-delivery stop gate', () => {
  it('carry-through-delivery: Stop stays blocked after integration, verification and delivery milestones are marked done until the requirement is verified and the release is verified post-publish', async () => {
    const c = await planned(MS);
    const { rq, ac } = await requirement(c, 'Implement the export and publish the release to npm');
    expect(store.readActive(c.projectRoot).activeMissionId).toBe(c.missionId);
    // 1. integration open: the plan lane holds Stop on the first unfinished stage
    let o = await gate(c);
    expect(o.decision).toBe('block');
    expect(o.reason).toMatch(/Start INT: integrate the implementation/);
    // 2. verification and delivery milestones are only CLAIMED done: the plan is complete, yet the requirement lane still holds Stop
    for (const id of ['INT', 'VER', 'DEL']) await done(c, id);
    expect(readPlan(c.projectRoot, c.missionId).complete).toBe(true);
    o = await gate(c);
    expect(o.decision).toBe('block');
    expect(o.reason).toMatch(new RegExp(`${rq.id}.*lack verified acceptance evidence`));
    // the delivery step itself is not authorized and the closure check lists the missing publish receipt
    expect(guardCommand('npm publish', { st: readPlan(c.projectRoot, c.missionId) })).toMatchObject({ allowed: false, reason: 'release-gate' });
    expect(JSON.stringify((await closure(c)).items)).toMatch(/release-receipt-missing/);
    // 3. verified AC evidence alone does not make delivery done: Stop still holds on the missing publish receipt
    expect(await verify(c, ac.id, 'vitest#export')).toBe(true);
    expect((await closure(c)).release).toMatchObject({ code: 'release-receipt-missing' });
    o = await gate(c);
    expect(o.decision).toBe('block');
    expect(o.reason).toMatch(/required authorized delivery is not proven.*release-receipt-missing/);
    // 4. publish receipt without registry proof is package proof only
    await intendMutation({ ...A(c), id: 'pub1', action: 'publish', target: '@x/y@1.0.0' });
    await confirmMutation({ ...A(c), id: 'pub1', outcome: 'success', ref: 'npm-publish.log' });
    expect((await closure(c)).release).toMatchObject({ code: 'release-registry-proof-missing' });
    o = await gate(c);
    expect(o.decision).toBe('block');
    expect(o.reason).toMatch(/release-registry-proof-missing/);
    // 5. a release with a post-publish verified ref completes the delivery proof; the Stop gate releases
    await setCandidate({ ...A(c), id: 'cand-1', version: '1.0.0' });
    await recordRelease({ ...A(c), version: '1.0.0', verifiedRef: 'post-publish.json' });
    const after = await closure(c);
    expect(after.release).toBeUndefined();
    expect(JSON.stringify(after.items)).not.toMatch(/release-/);
    expect(await gate(c)).toMatchObject({ decision: 'allow' });
  });

  it('carry-through-delivery: an open delivery milestone holds Stop even when the requirement is already verified', async () => {
    const c = await planned(MS);
    const { ac } = await requirement(c, 'Implement the export');
    expect(await verify(c, ac.id, 'vitest#export')).toBe(true);
    await done(c, 'INT'); await done(c, 'VER');
    const o = await gate(c);
    expect(o.decision).toBe('block');
    expect(o.reason).toMatch(/Start DEL: authorized delivery/);
    await done(c, 'DEL');
    expect(await gate(c)).toMatchObject({ decision: 'allow' });
  });

  it('carry-through-delivery: delivery is authorized only once release verification and review evidence exist on the current candidate', async () => {
    const c = await planned(MS);
    const st = () => readPlan(c.projectRoot, c.missionId);
    const { setPlan } = await import('../../../template_project/.claude/ukit/runtime/mission/plan.mjs');
    await setPlan({ ...A(c), objective: 'export', releaseGates: ['release-verify', 'review'], milestones: MS });
    expect(guardCommand('npm publish', { st: st() })).toMatchObject({ allowed: false, reason: 'release-gate' });
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'verify.json' });
    expect(guardCommand('npm publish', { st: st(), configChannel: 'latest' })).toMatchObject({ allowed: false });
    await addEvidence({ ...A(c), kind: 'review', ref: 'review.md' });
    expect(guardCommand('npm publish', { st: st(), configChannel: 'latest' })).toMatchObject({ allowed: true, kind: 'publish' });
  });
});
