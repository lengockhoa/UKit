// @test-size medium
// V5-01 w13 lane 2: reevaluation under the same task and goal when material input changes, per-requirement linking with
// retained remaining dependencies, and reuse of proof from independent unaffected work.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots } from './_wp3-helpers.js';
import { MASTER, STEER, send, dispatch, evidence, gs, check, write, repoMission, loadGraph } from './w132ReevaluationHarness.js';
import { taskRevision } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { listMaterials } from '../../template_project/.claude/ukit/runtime/mission/materials.mjs';

afterEach(cleanRoots);
const MASTER_APPX = 'Add pagination to the audit table.\nBuild the importer described in the attached appendix `appendix-a.md`.';

describe('material input change reopens the same task, never a new one', () => {
  // V5-01 #314
  it('steering after a closable result reopens the SAME task id under the same goal and re-proof closes it again', async () => {
    const c = await repoMission();
    await dispatch(c, 'd1', { task_id: 'T-1', run_in_background: false });
    const goalId = gs(c).goalId;
    await evidence(c, 'AC-1', { ref: 'csv test r1', files: ['src/csv.js'] });
    await evidence(c, 'AC-2', { ref: 'audit test r1', files: ['src/audit.js'] });
    expect((await check(c)).verdict).toBe('closable');
    await send(c, STEER);
    const taskIds = Object.keys((await loadGraph(c)).state.tasks);
    const r = await check(c);
    expect(r.verdict).not.toBe('closable');
    expect(r.unverified.map((u) => u.id)).toContain('R-1');
    expect(r.audit.find((a) => a.id === 'R-1').outcome).toBe('unverified');
    expect((await loadGraph(c)).tasksForReq('R-1').map((t) => t.id)).toEqual(['T-1']); // no replacement task for R-1
    expect(taskIds).toEqual(expect.arrayContaining(['T-1', 'T-2']));
    expect(taskRevision((await loadGraph(c)).state.tasks['T-1'])).toBe(2);
    expect(gs(c).goalId).toBe(goalId);
    await evidence(c, 'AC-1', { ref: 'csv test r2 semicolons', files: ['src/csv.js'] });
    const done = await check(c);
    expect(done.stale).toEqual([]);
    expect(done.audit.find((a) => a.id === 'R-1')).toMatchObject({ outcome: 'satisfied' });
    expect(done.audit.find((a) => a.id === 'R-1').results.map((x) => x.taskRevision)).toEqual([2]);
  });
  // V5-01 #314
  it('an appendix that arrives before final integration joins the same mission and keeps its dependency open until proven', async () => {
    const c = await repoMission(MASTER_APPX);
    const mission = c.missionId;
    const g0 = await loadGraph(c);
    const ids0 = Object.keys(g0.state.tasks);
    expect(listMaterials(c.projectRoot, mission)[0]).toMatchObject({ ref: 'appendix-a.md', status: 'missing' });
    write(c, 'appendix-a.md', 'Importer must reject files over 10 MB.');
    await send(c, 'Continue with the importer.');
    const g1 = await loadGraph(c);
    expect(listMaterials(c.projectRoot, mission)[0].status).toBe('available');
    expect(Object.keys(g1.state.tasks)).toEqual(expect.arrayContaining(ids0));
    expect(Object.values(g1.state.reqs).some((r) => /reject files over 10 MB/.test(r.text))).toBe(true);
    const late = Object.values(g1.state.reqs).find((r) => /reject files over 10 MB/.test(r.text));
    expect((await check(c)).unverified.map((u) => u.id)).toContain(late.id);
  });
  // V5-01 #360
  it('a dispatch launched after steering is the same task at revision 2 with the steering excerpt and a resolver to the full original', async () => {
    const c = await repoMission();
    await dispatch(c, 'old', { task_id: 'T-1' });
    await send(c, STEER);
    const r = await dispatch(c, 'new', { task_id: 'T-1' });
    const ctx = r.verdict.additionalContext;
    expect(gs(c).dispatches.find((d) => d.toolUseId === 'old')).toMatchObject({ taskId: 'T-1', taskRevision: 1 });
    expect(gs(c).dispatches.find((d) => d.toolUseId === 'new')).toMatchObject({ taskId: 'T-1', taskRevision: 2 });
    expect(ctx).toContain('semicolons');
    expect(ctx).toContain('ukit mission detail');
    expect(ctx).not.toContain('audit log viewer');
  });
});

describe('linking to the exact requirement and retaining the remaining dependency', () => {
  // V5-01 #395
  it('after a session change the verified requirement is satisfied while the unreadable appendix stays an explicit open dependency with its file and prompt', async () => {
    const c = await repoMission(MASTER_APPX);
    await evidence(c, 'AC-1', { ref: 'pagination test PASS', files: ['src/audit.js'] });
    const fresh = { ...c, sessionKey: 'fresh-session' };
    const r = await check(fresh);
    expect(r.audit.find((a) => a.id === 'R-1')).toMatchObject({ outcome: 'satisfied', promptId: 'P-1' });
    expect(r.audit.find((a) => a.id === 'R-1').results[0]).toMatchObject({ acId: 'AC-1', kind: 'test', ref: 'pagination test PASS' });
    expect(r.requirements.satisfied).toBe(1);
    expect(r.materials).toEqual([{ ref: 'appendix-a.md', promptId: 'P-1', reason: expect.any(String) }]);
    expect(r.verdict).not.toBe('closable');
    expect(r.items.some((i) => i.includes('missing material appendix-a.md'))).toBe(true);
  });
  // V5-01 #418
  it('a resolved finding is linked to its own requirement: only that audit entry changes and the other open requirement is retained', async () => {
    const c = await repoMission();
    await evidence(c, 'AC-2', { ref: 'audit test PASS', files: ['src/audit.js'] });
    const before = await check(c);
    expect(before.audit.map((a) => [a.id, a.outcome])).toEqual([['R-1', 'unverified'], ['R-2', 'satisfied']]);
    await send(c, 'Final appendix: the audit viewer must never show deleted rows.');
    const mid = await check(c);
    const added = mid.audit.find((a) => /never show deleted rows/.test(JSON.stringify(a)) || a.id === 'R-3');
    expect(added.outcome).toBe('unverified');
    expect(mid.audit.find((a) => a.id === 'R-2').outcome).toBe('satisfied');
    expect(mid.audit.find((a) => a.id === 'R-1').outcome).toBe('unverified');
    expect(mid.unverified.map((u) => u.id)).toEqual(['R-1', added.id]);
    await evidence(c, 'AC-3', { ref: 'no deleted rows test PASS', files: ['src/audit.js'] });
    const after = await check(c);
    expect(after.audit.find((a) => a.id === added.id).outcome).toBe('satisfied');
    expect(after.audit.find((a) => a.id === 'R-1').outcome).toBe('unverified');
  });
});

describe('proof from independent unaffected work is reused', () => {
  // V5-01 #450
  it('editing one requirement file leaves the other requirement proof valid and only the affected one stale', async () => {
    const c = await repoMission();
    await evidence(c, 'AC-1', { ref: 'csv test PASS', files: ['src/csv.js'] });
    await evidence(c, 'AC-2', { ref: 'audit test PASS', files: ['src/audit.js'] });
    expect((await check(c)).verdict).toBe('closable');
    write(c, 'src/csv.js', 'export const csv = 2;\n');
    const r = await check(c);
    expect(r.stale).toEqual([{ id: 'R-1', files: ['src/csv.js'] }]);
    expect(r.audit.find((a) => a.id === 'R-2')).toMatchObject({ outcome: 'satisfied' });
    expect(r.audit.find((a) => a.id === 'R-2').results).toHaveLength(1);
    expect(r.requirements).toEqual({ total: 2, satisfied: 1 });
  });
  // V5-01 #373
  it('a steering variation bumps the revision of the affected task only and leaves the unrelated task at revision 1 without a new task', async () => {
    const c = await repoMission();
    let g = await loadGraph(c);
    expect(Object.values(g.state.tasks).map((t) => taskRevision(t))).toEqual([1, 1]);
    await send(c, STEER);
    g = await loadGraph(c);
    expect(g.tasksForReq('R-1').map((t) => t.id)).toEqual(['T-1']);
    expect(g.state.tasks['T-1'].revisionLog).toEqual([{ revision: 2, predecessor: 1, promptId: expect.any(String), reqIds: ['R-3'] }]);
    expect(taskRevision(g.state.tasks['T-2'])).toBe(1);
    expect(g.state.tasks['T-2'].revisionLog || []).toEqual([]);
  });
});
