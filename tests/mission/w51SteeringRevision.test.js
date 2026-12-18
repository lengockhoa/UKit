// V5-01 wave-5: steering revision. A steering prompt records its exact new material, source, order and predecessor
// revision; the original master and unaffected work stay as they were; replays never relaunch; late results stay on the
// revision they were produced for.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { mutateGraph, taskRevision } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { listPrompts, readPromptText } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const MASTER = 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.';
const STEER = 'Update the CSV export on the reports page to use semicolons.';
const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const dispatch = (c, id, extra = {}) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, ukit_harness: 'codex', tool_input: { description: `worker ${id}`, prompt: `work ${id}`, run_in_background: true, ...extra } } });
const evidence = (c, acId, ev) => mutateGraph(c, (g) => g.recordEvidence(acId, { kind: 'test', ...ev }));
const gs = (c) => goalStatus(c.projectRoot, c.missionId, c.sessionKey);
const revises = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'task.revise');
const reqMap = (g) => Object.fromEntries(Object.values(g.state.reqs).map((r) => [r.id, { text: r.text, promptId: r.promptId, parent: r.parent || null, status: r.status }]));

async function start() {
  const c = await setup();
  await send(c, MASTER);
  return c;
}

describe('steering provenance', () => {
  // V5-01 #163
  it('records the exact new material, its source prompt and span, its order and the predecessor revision', async () => {
    const c = await start();
    await send(c, STEER);
    const g = await loadGraph(c);
    const t1 = g.state.tasks['T-1'];
    expect(t1.revisionLog).toEqual([{ revision: 2, predecessor: 1, promptId: 'P-2', reqIds: ['R-3'] }]);
    const r3 = g.state.reqs['R-3'];
    expect(r3).toMatchObject({ text: STEER.replace(/\.$/, ''), promptId: 'P-2', parent: 'R-1' });
    const src = readPromptText(c.projectRoot, c.missionId, listPrompts(c.projectRoot, c.missionId)[1]).text;
    expect(src.slice(r3.span.start, r3.span.end)).toBe(r3.text);
    expect(listPrompts(c.projectRoot, c.missionId).map((p) => p.promptId)).toEqual(['P-1', 'P-2']); // order of the source prompts
    await send(c, 'Adjust the CSV export on the reports page to quote every field.');
    const log = (await loadGraph(c)).state.tasks['T-1'].revisionLog;
    expect(log.map((x) => [x.predecessor, x.revision, x.promptId])).toEqual([[1, 2, 'P-2'], [2, 3, 'P-3']]);
  });

  // V5-01 #164
  it('keeps the original master byte-identical while the requirements and the evidence predicate move to the new revision', async () => {
    const c = await start();
    await evidence(c, 'AC-1', { ref: 'csv test r1' });
    expect((await closureCheck(c)).stale).toEqual([]);
    await send(c, STEER);
    const p1 = listPrompts(c.projectRoot, c.missionId)[0];
    expect(readPromptText(c.projectRoot, c.missionId, p1)).toEqual({ text: MASTER, complete: true });
    const g = await loadGraph(c);
    expect(g.state.reqs['R-1'].text).toBe('Add a CSV export to the reports page');
    expect(Object.keys(g.state.reqs)).toContain('R-3');
    expect(g.state.acs['AC-1'].status).toBe('stale'); // the r1 proof no longer satisfies the revised task
    expect(g.state.acs['AC-1'].evidence.map((e) => e.taskRevision)).toEqual([1]);
    expect((await closureCheck(c)).unverified.map((u) => u.id)).toContain('R-1');
    await evidence(c, 'AC-1', { ref: 'csv test r2 semicolons' });
    const g2 = await loadGraph(c);
    expect(g2.state.acs['AC-1'].status).toBe('verified');
    expect(g2.state.acs['AC-1'].evidence.at(-1).taskRevision).toBe(2);
    expect((await closureCheck(c)).unverified.map((u) => u.id)).not.toContain('R-1');
  });
});

describe('root identity and unaffected work', () => {
  // V5-01 #363
  it('compares prior and current requirement maps: earlier entries are unchanged, the new one is added, root task and goal stay stable', async () => {
    const c = await start();
    await dispatch(c, 'd1', { task_id: 'T-1' });
    const before = reqMap(await loadGraph(c));
    const goalBefore = gs(c).goalId;
    await send(c, STEER);
    const after = reqMap(await loadGraph(c));
    expect(Object.keys(before)).toEqual(['R-1', 'R-2']);
    expect({ 'R-1': after['R-1'], 'R-2': after['R-2'] }).toEqual(before);
    expect(after['R-3']).toEqual({ text: STEER.replace(/\.$/, ''), promptId: 'P-2', parent: 'R-1', status: 'active' });
    const g = await loadGraph(c);
    expect(g.tasksForReq('R-1').map((t) => t.id)).toEqual(['T-1']);
    expect(g.state.tasks['T-1'].title).toBe('Add a CSV export to the reports page');
    expect(gs(c).goalId).toBe(goalBefore);
  });

  // V5-01 #365
  it('an unaffected verified result stays accepted after steering without any extra dispatch or evidence', async () => {
    const c = await start();
    await dispatch(c, 'd2', { task_id: 'T-2' });
    await evidence(c, 'AC-2', { ref: 'audit viewer test PASS', taskRevision: 1 });
    const runs = gs(c).dispatches.length;
    await send(c, STEER);
    const g = await loadGraph(c);
    expect(taskRevision(g.state.tasks['T-2'])).toBe(1);
    expect(g.state.acs['AC-2'].status).toBe('verified');
    expect(g.state.acs['AC-2'].evidence).toHaveLength(1);
    const r = await closureCheck(c);
    expect(r.stale.map((s) => s.id)).not.toContain('R-2');
    expect(r.unverified.map((u) => u.id)).not.toContain('R-2');
    expect(gs(c).dispatches).toHaveLength(runs);
  });
});

describe('replays and late results', () => {
  // V5-01 #366
  it('replaying the same accepted steering and the same dispatch keeps revisions, revise events and launch counts unchanged', async () => {
    const c = await start();
    await send(c, STEER);
    await dispatch(c, 'd1', { task_id: 'T-1' });
    const snap = async () => ({ rev: taskRevision((await loadGraph(c)).state.tasks['T-1']), revises: revises(c).length, reqs: Object.keys((await loadGraph(c)).state.reqs).length, dispatches: gs(c).dispatches.length, open: gs(c).openJobs.length });
    const first = await snap();
    expect(first).toEqual({ rev: 2, revises: 1, reqs: 3, dispatches: 1, open: 1 });
    await send(c, STEER);
    await dispatch(c, 'd1', { task_id: 'T-1' });
    expect(await snap()).toEqual(first);
  });

  // V5-01 #367
  it('a late result from a worker launched under revision 1 stays attached to revision 1 and the final valid proof is the revision 2 one', async () => {
    const c = await start();
    await dispatch(c, 'old', { task_id: 'T-1' });
    expect(gs(c).dispatches[0]).toMatchObject({ toolUseId: 'old', taskId: 'T-1', taskRevision: 1 });
    await send(c, STEER);
    await evidence(c, 'AC-1', { ref: 'late result from old', taskRevision: 1 });
    let g = await loadGraph(c);
    expect(g.state.acs['AC-1'].evidence.map((e) => [e.ref, e.taskRevision])).toEqual([['late result from old', 1]]);
    expect((await closureCheck(c)).stale).toEqual([{ id: 'R-1', files: [], reason: 'revision-changed' }]);
    await dispatch(c, 'new', { task_id: 'T-1' });
    expect(gs(c).dispatches.find((d) => d.toolUseId === 'new').taskRevision).toBe(2);
    await evidence(c, 'AC-1', { ref: 'result from new', taskRevision: 2 });
    g = await loadGraph(c);
    expect(g.state.acs['AC-1'].evidence.map((e) => [e.ref, e.taskRevision])).toEqual([['late result from old', 1], ['result from new', 2]]);
    expect((await closureCheck(c)).stale).toEqual([]);
  });

  // V5-01 #372
  it('links the steering change only to the affected obligation, keeps the other evidence and retains the genuine remaining dependency', async () => {
    const c = await start();
    await evidence(c, 'AC-2', { ref: 'audit viewer test PASS' });
    await send(c, STEER);
    const g = await loadGraph(c);
    const fromSteer = g.state.edges.filter((e) => e.promptId === 'P-2');
    expect(fromSteer.map((e) => [e.from, e.to]).sort()).toEqual([['R-3', 'R-1'], ['T-3', 'T-1']]);
    expect(fromSteer.some((e) => ['R-2', 'T-2'].includes(e.to) || ['R-2', 'T-2'].includes(e.from))).toBe(false);
    expect(Object.values(g.state.tasks).filter((t) => t.revisedBy === 'P-2').map((t) => t.id)).toEqual(['T-1']);
    expect(g.state.tasks['T-3'].reqIds).toEqual(['R-3']); // the new material is proven by its own requirement
    const r = await closureCheck(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.unverified.map((u) => u.id).sort()).toEqual(['R-1', 'R-3']);
    expect(r.requirements.satisfied).toBe(1); // R-2 keeps its proof
  });
});
