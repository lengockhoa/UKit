// @test-size medium
// b28 lane E: durable-plan bindings over the real journal — owner decisions bind source, owner, task and effective
// revision together and a result from another owner is a recorded failure (V5-20:045); the publish gate waits for the
// owner grant while the dev task state/queue and the continuation owner (controller lease) keep working (V5-14:373);
// the restore dedupe pointer generated before an owner STOP is rechecked against the new owner-task-entry state, not
// reused blindly (V5-20:056); and steering a task revision reconciles in-flight dispatches and old evidence (V5-08:350).
// 4 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, events, missionOf, writeJson } from '../b25/_e-helpers.js';
import { readPlan, decisionValidity, standingOwnerStop } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { renderRestore } from '../../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { staleDispatches, goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { loadGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

const PASSING = 'node -e "process.exit(0)"';
async function withMaster(masterText) {
  const root = mkRoot();
  const cli = cliAs(root, 's1');
  fs.writeFileSync(path.join(root, 'master.md'), masterText);
  expect((await cli('capture', '--master', 'master.md')).out).toContain('prompt captured');
  return { root, cli, mid: missionOf(root) };
}

describe('b28 E: owner decisions bind source, owner, task and effective revision', () => {
  it('[e-20-045] a decision records task+req+candidate+task revision together and stays valid; a plan job keeps its session owner and a result naming another owner is a failure, never success', async () => {
    const c = await withMaster('Implement the CSV exporter in src/export.js.\n');
    expect((await c.cli('plan', 'set', writeJson(c.root, 'plan.json', { objective: 'export', milestones: [{ id: 'M1', title: 'build' }] }))).code).toBe(0);
    expect((await c.cli('plan', 'candidate', 'c1', '1.0.0')).out).toContain('candidate c1');
    // the decision binds source (req), task, candidate and the effective task revision in ONE record
    expect((await c.cli('plan', 'decision', 'd1', 'use the plain csv writer', '--task', 'T-1', '--req', 'R-1')).out).toContain('decision d1 recorded');
    const dec = events(c.root, 'decision.record')[0].data;
    expect(dec).toMatchObject({ id: 'd1', taskId: 'T-1', reqId: 'R-1', candidate: 'c1', taskRev: 1 });
    // it is valid against the CURRENT candidate/task/requirement inputs
    expect(await decisionValidity({ projectRoot: c.root, missionId: c.mid })).toEqual([{ id: 'd1', valid: true, reasons: [] }]);
    // the plan job keeps its producer: session owner and controller generation on the job record
    expect((await c.cli('plan', 'job', 'start', 'j1', 'build', '--owner', 's1', '--command', 'yarn build')).out).toContain('job j1 started');
    const job = readPlan(c.root, c.mid).jobs.find((j) => j.jobId === 'j1');
    expect(job).toMatchObject({ jobId: 'j1', kind: 'build', candidate: 'c1', attempt: 1, status: 'running', owner: 's1', command: 'yarn build', by: { session: 's1' } });
    // the same kind+candidate+key while running is refused (no double-reservation)
    const dup = await c.cli('plan', 'job', 'start', 'j2', 'build');
    expect(dup.code).toBe(1);
    expect(dup.out).toContain('already-running');
    // a success naming ANOTHER owner is recorded as failure with both values, never as success
    const end = await c.cli('plan', 'job', 'end', 'j1', 'success', 'out.log', '--owner', 's2', '--command', 'yarn build');
    expect(end.out).toContain('recorded as failure: result came from owner "s2", not the job owner "s1"');
    expect(readPlan(c.root, c.mid).jobs.find((j) => j.jobId === 'j1')).toMatchObject({ status: 'failure', ownerMismatch: { requested: 's1', executed: 's2' } });
  });
});

describe('b28 E: publish waits for the owner grant; dev state and the continuation owner keep working', () => {
  it('[e-14-373] with the release-grant gate named, npm publish is refused while the grant is missing (dev job state running independently); the grant plus the other release evidence flips the gate and the controller lease owner is unchanged throughout', async () => {
    const c = await withMaster('Implement the CSV exporter in src/export.js.\nThen publish the package to npm.\n');
    expect((await c.cli('plan', 'set', writeJson(c.root, 'plan.json', { objective: 'export + publish', milestones: [{ id: 'M1', title: 'ship' }], releaseGates: ['release-verify', 'review', 'release-grant'] }))).code).toBe(0);
    expect((await c.cli('plan', 'candidate', 'c1', '1.0.0')).out).toContain('candidate c1');
    // the publish gate is unmet while the grant is missing: refused with the exact gate list
    const g1 = await c.cli('guard', 'npm', 'publish');
    expect(g1.code).toBe(1);
    expect(g1.out).toContain('mission guard: REFUSED - release gate unmet (not-eligible; missing: ');
    expect(g1.out).toContain('release-grant');
    // task state/queue keep working under the wait: the dev milestone job runs, queued as attempt 1
    expect((await c.cli('plan', 'job', 'start', 'j1', 'build')).out).toContain('job j1 started');
    expect(readPlan(c.root, c.mid).jobs.find((j) => j.jobId === 'j1')).toMatchObject({ status: 'running', attempt: 1, candidate: 'c1' });
    // continuation owner: the controller lease held by s1 is unchanged before and after the grant
    expect((await c.cli('controller', 'acquire')).out).toMatch(/controller acquire ok \(generation 1/);
    // the remaining release evidence is recorded; only the grant is still missing
    expect((await c.cli('plan', 'evidence', 'release-verify', PASSING)).out).toContain('evidence release-verify');
    expect((await c.cli('plan', 'evidence', 'review', 'review-ok')).out).toContain('evidence review');
    const g2 = await c.cli('guard', 'npm', 'publish');
    expect(g2.code).toBe(1);
    expect(g2.out).toContain('missing: release-grant');
    // the owner grant (bound to the current candidate version) closes the last gate
    expect((await c.cli('plan', 'grant', '1.0.0', '--action', 'publish', '--by', 'owner')).out).toContain('release grant 1.0.0 recorded');
    const g3 = await c.cli('guard', 'npm', 'publish');
    expect(g3.code).toBe(0);
    expect(g3.out).toContain('mission guard: allowed');
    expect((await c.cli('controller', 'status')).out).toContain('controller s1 generation 1 active');
    // a grant bound to another version does not satisfy the gate for THIS candidate
    const c2 = await withMaster('Implement the CSV exporter in src/export.js.\nThen publish the package to npm.\n');
    await c2.cli('plan', 'set', writeJson(c2.root, 'plan2.json', { objective: 'export + publish', milestones: [{ id: 'M1', title: 'ship' }], releaseGates: ['release-verify', 'review', 'release-grant'] }));
    await c2.cli('plan', 'candidate', 'c1', '1.0.0');
    await c2.cli('plan', 'evidence', 'release-verify', PASSING);
    await c2.cli('plan', 'evidence', 'review', 'review-ok');
    await c2.cli('plan', 'grant', '9.9.9', '--action', 'publish');
    const gBad = await c2.cli('guard', 'npm', 'publish');
    expect(gBad.code).toBe(1);
    expect(gBad.out).toContain('missing: release-grant');
  });
});

describe('b28 E: the restore dedupe pointer is rechecked against owner-task-entry state changes', () => {
  it('[e-20-056] a generated restore copy stored before an owner STOP is not reused blindly: after the STOP the next render names the standing STOP, the deduped pointer then carries it into fresh windows, and no new job starts under the STOP', async () => {
    const c = await withMaster('Implement the CSV exporter in src/export.js.\n');
    await c.cli('plan', 'set', writeJson(c.root, 'plan.json', { objective: 'export', milestones: [{ id: 'M1', title: 'build' }] }));
    expect((await c.cli('dispatch', 'start', 'd0', 'work the exporter')).code).toBe(0);
    // session 2 generates its restore copy from the pre-STOP state
    const r1 = await renderRestore({ projectRoot: c.root, missionId: c.mid, sessionKey: 's2' });
    expect(r1.deduped).toBe(false);
    expect(r1.text).not.toContain('owner STOP in P-');
    // a REAL owner task entry (owner STOP) lands after the copy was generated
    expect((await c.cli('capture', 'stop')).out).toContain('[owner STOP] state saved');
    // the earlier generated copy is rechecked against the new state, not reused: the next render names the STOP
    const r2 = await renderRestore({ projectRoot: c.root, missionId: c.mid, sessionKey: 's2' });
    expect(r2.deduped).toBe(false);
    expect(r2.text).toMatch(/owner STOP in P-\d+: wait for a new owner prompt/);
    // the deduped pointer then carries exactly that fact into a fresh window (same-id resume / compact)
    const r3 = await renderRestore({ projectRoot: c.root, missionId: c.mid, sessionKey: 's2' });
    expect(r3.deduped).toBe(true);
    expect(r3.text).toContain(`context unchanged since last restore (${r2.hash})`);
    expect(r3.text).toMatch(/owner STOP in P-\d+/);
    // the standing STOP the pointer names is the real one, and no new job starts under it
    const stop = standingOwnerStop(listPrompts(c.root, c.mid));
    expect(r3.text).toContain(`owner STOP in ${stop.promptId}`);
    const j = await c.cli('job', 'start', 'j2', 'sleep', '60');
    expect(j.out).toContain('not attached (goal-stopped');
    expect(goalStatus(c.root, c.mid, 's1').stopped).toMatchObject({ checkpoint: 1 });
  });
});

describe('b28 E: prompt-revision reconciliation for in-flight dispatches and old evidence', () => {
  it('[e-08-350] steering revises T-1: the dispatch launched under r1 is reconciled stale on restore, evidence proven at r1 is not reused (recovery names both revisions), fresh verification records the new revision, and a task-less dispatch is out of scope', async () => {
    const c = await withMaster('Implement the CSV exporter in src/export.js.\n');
    expect((await c.cli('dispatch', 'start', 'd0', 'work the exporter', '--task', 'T-1')).code).toBe(0);
    expect((await c.cli('verify', 'AC-1', 'test', PASSING, '--run')).out).toContain('verified AC-1');
    // the steering prompt (defect cue + overlap with R-1) revises the task: revision 2, steered by the new prompt
    const capSteer = await c.cli('capture', 'fix the CSV exporter in src/export.js');
    expect(capSteer.out).toContain('prompt captured');
    const rev = events(c.root, 'task.revise').find((e) => e.data.id === 'T-1');
    expect(rev.data.promptId).toBe('P-2');
    expect(rev.data.reqIds).toEqual(['R-2']);
    // a second dispatch WITHOUT a task binding is a capability variation outside the stale flag's contract
    expect((await c.cli('dispatch', 'start', 'd1', 'unbound follow-up')).code).toBe(0);
    const g = await loadGraph({ projectRoot: c.root, missionId: c.mid });
    const goal = goalStatus(c.root, c.mid, 's1');
    // the exact reconciliation: only the task-bound r1 dispatch is stale; the unbound one is out of scope
    expect(staleDispatches(g, goal.dispatches)).toEqual([{ toolUseId: 'd0', taskId: 'T-1', launchedRevision: 1, currentRevision: 2 }]);
    const r = await renderRestore({ projectRoot: c.root, missionId: c.mid, sessionKey: 's1' });
    expect(r.text).toContain('- STALE dispatch d0: launched under T-1 r1, task now r2');
    expect(r.text).not.toContain('STALE dispatch d1');
    // evidence proven at r1 is not reused for the revised task: the evaluator marks the proof stale and the drift diagnostic names it
    expect(capSteer.out).toContain('drift: stale-ac AC-1');
    let cl = await c.cli('close-check', '--json');
    let rep = JSON.parse(cl.out);
    expect(rep.unverified.map((x) => `${x.id}:${x.reason}`)).toContain('R-1:unverified-ac');
    // fresh verification after the revision records proof at the CURRENT revision; the steering's own corrective
    // requirement stays open until it has its own proof
    expect((await c.cli('verify', 'AC-1', 'test', PASSING, '--run')).out).toContain('verified AC-1');
    cl = await c.cli('close-check', '--json');
    rep = JSON.parse(cl.out);
    expect(rep.unverified.map((x) => x.id)).toEqual(['R-2']);
    expect(rep.requirements).toMatchObject({ total: 2, satisfied: 1 });
    const g2 = await loadGraph({ projectRoot: c.root, missionId: c.mid });
    expect(g2.state.acs['AC-1'].evidence.map((e) => e.taskRevision)).toEqual([1, 2]);
    expect(g2.state.acs['AC-1'].status).toBe('verified');
  });
});
