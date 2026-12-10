// @test-size small
// Wave 10 (N=6) V5-08: canonical state locations, textual handoff context labelling, candidate change scope,
// dependents verified before closure, tolerance of earlier stored data.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { recordMemoryItem } from '../../template_project/.claude/ukit/runtime/mission/working.mjs';
import { writeCheckpoint, latestCheckpoint } from '../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { setPlan, setCandidate, addEvidence, startJob, endJob, recordDecision, updateMilestone, readPlan, nextStep, reconcile } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';

afterEach(cleanRoots);
const A = (c, x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
const plan = (c, ms = [{ id: 'M1', title: 'one' }]) => setPlan({ ...A(c), objective: 'x', milestones: ms });

describe('w106 V5-08 canonical state, labelled context and earlier data', () => {
  // V5-08 #42 and #41
  it('the canonical task store lives under one mission dir holding journal, graph and checkpoint, written by the capture hook', async () => {
    const c = await setup('s1');
    await runHook({ projectRoot: c.projectRoot, deadlineMs: 4000, env: {}, payload: { session_id: 's1', hook_event_name: 'UserPromptSubmit', prompt: 'Add the export button to the report page.' } });
    await writeCheckpoint({ ...A(c), git: { head: 'abc1234', branch: 'main' } });
    const dir = missionDir(c.projectRoot, c.missionId);
    const names = fs.readdirSync(dir, { recursive: true }).map(String);
    expect(names.some((n) => /graph/i.test(n))).toBe(true);
    expect(names.some((n) => /prompts|journal/i.test(n))).toBe(true);
    expect(names.some((n) => /checkpoints?[\\/]1\.json$/.test(n))).toBe(true);
    expect(latestCheckpoint(c.projectRoot, c.missionId)).toMatchObject({ seq: 1, git: { branch: 'main' } });
  });

  // V5-08 #47
  it('a textual handoff kept as a hypothesis is restored labelled unverified, never as a decision or fact', async () => {
    const c = await setup('s1');
    await runHook({ projectRoot: c.projectRoot, deadlineMs: 4000, env: {}, payload: { session_id: 's1', hook_event_name: 'UserPromptSubmit', prompt: 'Add the export button to the report page.' } });
    await recordMemoryItem({ ...A(c), bucket: 'hypothesis', text: 'handoff note says the exporter lives in lib/export.js' });
    const text = (await renderRestore({ ...A(c, { sessionKey: 's2' }) })).text;
    expect(text).toContain('HYPOTHESIS (unverified)');
    expect(text).toMatch(/HYPOTHESIS \(unverified\) [\w-]+: handoff note says the exporter/);
    expect(text).not.toMatch(/DECISION[^\n]*handoff note says/);
  });

  // V5-08 #56
  it('earlier stored data without plan fields or with unknown checkpoint fields is still restored', async () => {
    const c = await setup('s1');
    await runHook({ projectRoot: c.projectRoot, deadlineMs: 4000, env: {}, payload: { session_id: 's1', hook_event_name: 'UserPromptSubmit', prompt: 'Add the export button to the report page.' } });
    const cp = await writeCheckpoint({ ...A(c), git: { head: 'abc1234', branch: 'main' } });
    const f = path.join(missionDir(c.projectRoot, c.missionId), 'checkpoints', `${cp.seq}.json`);
    const old = JSON.parse(fs.readFileSync(f, 'utf8'));
    delete old.plan; delete old.nextAction; old.futureField = { x: 1 };
    fs.writeFileSync(f, JSON.stringify(old));
    const text = (await renderRestore({ ...A(c, { sessionKey: 's2' }), git: { head: 'abc1234', branch: 'main' } })).text;
    expect(text).toContain('checkpoint #1');
    expect(text).toContain('Add the export button');
    fs.writeFileSync(f, '{broken');
    expect((await renderRestore({ ...A(c, { sessionKey: 's2' }) })).text).toContain('Add the export button');
  });
});

describe('w106 V5-08 candidate scope and dependents before closure', () => {
  // V5-08 #145 and #418
  it('changing the candidate marks exactly the dependent evidence jobs and decisions stale and names the actions to redo', async () => {
    const c = await setup('s1');
    await plan(c);
    await setCandidate({ ...A(c), id: 'cand-1' });
    await addEvidence({ ...A(c), kind: 'test', ref: 'r1' });
    await addEvidence({ ...A(c), kind: 'note', ref: 'unbound', candidate: '' });
    await recordDecision({ ...A(c), id: 'D1', decision: 'ship it', reqId: 'R-1' });
    await setCandidate({ ...A(c), id: 'cand-2' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.evidence.find((e) => e.ref === 'r1').stale).toBe(true);
    expect(st.evidence.find((e) => e.ref === 'unbound').stale).toBe(false);
    expect(st.decisions.find((d) => d.id === 'D1')).toMatchObject({ stale: true, reqId: 'R-1' });
    expect(reconcile(st, { candidate: "cand-3" }).actions.join(' ')).toContain('rerun required verification');
  });

  // V5-08 #430
  it('a dependent job still running blocks completion; closure is offered only after its result and the milestone are done', async () => {
    const c = await setup('s1');
    await plan(c, [{ id: 'M1', title: 'one' }]);
    await startJob({ ...A(c), jobId: 'verify-1', kind: 'tests', blocks: 'M1' });
    await updateMilestone({ ...A(c), id: 'M1', status: 'done' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('await-job');
    await endJob({ ...A(c), jobId: 'verify-1', outcome: 'failure' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('recover-job');
    await startJob({ ...A(c), jobId: 'verify-2', kind: 'tests', blocks: 'M1' });
    await endJob({ ...A(c), jobId: 'verify-2', outcome: 'success' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('complete');
  });
});
