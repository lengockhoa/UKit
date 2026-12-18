// Wave 6 (N=4) V5-09: completion evaluator - requirement references kept, evidence provenance distinct, foreign/unknown
// evidence rejected with a named disposition, every legitimate developer evidence kind preserved, open items handed on exactly.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { setPlanBlocker, setPlan, startJob } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const say = (c, prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, hook_event_name: 'UserPromptSubmit', prompt } });
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
async function mission(text = 'Fix the rounding bug in src/totals.js.') {
  const c = await setup('s1');
  await say(c, text);
  c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
  return c;
}
async function withAc(c) {
  const g = await loadGraph(c);
  const rq = Object.values(g.state.reqs)[0];
  const ac = Object.values(g.state.acs).find((a) => a.reqId === rq.id) || g.addAc({ taskId: g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/totals.js'] }).id, reqId: rq.id });
  const t = g.state.tasks[ac.taskId];
  return { g, rq, t, ac };
}

describe('completion evidence', () => {
  // V5-09 #127
  it('every legitimate developer evidence kind verifies an AC: test, commit, review and receipt', async () => {
    for (const kind of ['test', 'commit', 'review', 'receipt']) {
      const c = await mission();
      const { g, ac } = await withAc(c);
      // b30: a receipt is legitimate evidence only when bound to run provenance (a bare free-text receipt is refused by the closure audit)
      if (kind === 'receipt') { // the job origin it names must be one this mission actually recorded
        expect((await startJob({ projectRoot: c.projectRoot, missionId: c.missionId, jobId: 'job-127', kind: 'work' })).ok).toBe(true);
      }
      expect(g.recordEvidence(ac.id, { kind, ref: `${kind}-ref-1`, ...(kind === 'receipt' ? { jobId: 'job-127' } : {}) }), kind).toBe(true);
      await persistGraph(g, c);
      expect((await loadGraph(c)).state.acs[ac.id].status, kind).toBe('verified');
      const rr = await check(c); expect(rr.verdict, kind + JSON.stringify(rr.items)).toBe('closable');
    }
    const c = await mission();
    const { g, ac } = await withAc(c);
    expect(g.recordEvidence(ac.id, { kind: 'wish', ref: 'x' })).toBe(false);
    expect(g.recordEvidence(ac.id, { kind: 'test', ref: '' })).toBe(false);
  });

  // V5-09 #130
  // V5-09 #191
  it('evidence keeps distinct provenance: mission, task, job, worktree and revision', async () => {
    const c = await mission();
    const { g, ac, t } = await withAc(c);
    g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#a', jobId: 'job-9', worktree: '/wt/one' });
    g.recordEvidence(ac.id, { kind: 'review', ref: 'APPROVED', taskId: t.id });
    await persistGraph(g, c);
    const evs = (await loadGraph(c)).state.acs[ac.id].evidence;
    expect(evs[0]).toMatchObject({ kind: 'test', jobId: 'job-9', worktree: '/wt/one', missionId: c.missionId, taskId: t.id });
    expect(evs[1]).toMatchObject({ kind: 'review', taskId: t.id, missionId: c.missionId });
    expect(evs[1].jobId).toBeUndefined();
    expect(evs[1].worktree).toBeUndefined();
  });

  // V5-09 #138
  // V5-09 #168
  it('a receipt from another mission or another task is rejected with a named reason and its true origin, and never verifies', async () => {
    const c = await mission();
    const { g, ac } = await withAc(c);
    expect(g.recordEvidence(ac.id, { kind: 'receipt', ref: 'r1', missionId: 'M-other' })).toBe(false);
    expect(g.lastRejection).toBe('foreign-mission');
    expect(g.recordEvidence(ac.id, { kind: 'test', ref: 'r2', taskId: 'T-other' })).toBe(false);
    expect(g.lastRejection).toBe('foreign-task');
    await persistGraph(g, c);
    const loaded = (await loadGraph(c)).state.acs[ac.id];
    expect(loaded.status).not.toBe('verified');
    expect(loaded.rejected.map((r) => r.reason)).toEqual(['foreign-mission', 'foreign-task']);
    expect(loaded.rejected[0].origin).toMatchObject({ missionId: 'M-other' });
    expect(loaded.rejected[1].origin).toMatchObject({ taskId: 'T-other' });
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.unverified.map((u) => u.reason)).toEqual(['unverified-ac']);
  });

  // V5-09 #433
  it('an unknown or unavailable observation is the absence of evidence, never proof', async () => {
    const c = await mission();
    const { g, ac } = await withAc(c);
    for (const ref of ['unknown', 'UNAVAILABLE', 'unavailable: gateway down']) {
      expect(g.recordEvidence(ac.id, { kind: 'test', ref }), ref).toBe(false);
      expect(g.lastRejection).toBe('unavailable-evidence');
    }
    await persistGraph(g, c);
    expect((await loadGraph(c)).state.acs[ac.id].status).not.toBe('verified');
  });

  // V5-09 #128
  it('the closure audit keeps each requirement id, its source prompt and the exact verified result', async () => {
    const c = await mission();
    const { g, rq, ac } = await withAc(c);
    g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#totals' });
    await persistGraph(g, c);
    const r = await check(c);
    const row = r.audit.find((a) => a.id === rq.id);
    expect(row).toMatchObject({ id: rq.id, promptId: rq.promptId, outcome: 'satisfied' });
    expect(row.results).toEqual([expect.objectContaining({ acId: ac.id, kind: 'test', ref: 'vitest#totals' })]);
    expect(r.requirements).toEqual({ total: 1, satisfied: 1 });
  });

  // V5-09 #139
  // V5-09 #482
  it('open items are handed on exactly: unverified requirement, plan blocker with its resume trigger, never a bare pass', async () => {
    const c = await mission();
    const { g, rq } = await withAc(c);
    await persistGraph(g, c);
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'fix', milestones: [{ id: 'M1', title: 'x' }] });
    await setPlanBlocker({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'ci', cause: 'CI runner offline', prerequisite: 'runner back online' });
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.audit.find((a) => a.id === rq.id)).toMatchObject({ outcome: 'unverified', results: [] });
    expect(r.items).toContain(`${rq.id}: no verified AC evidence`);
    expect(r.items).toContain('plan blocker ci: CI runner offline; resume when: runner back online');
    expect(r.blockers).toEqual([{ id: 'ci', cause: 'CI runner offline' }]);
  });

  // V5-09 #134
  it('the closure check is read-only: it owns no persistent effect, so repeated checks append nothing', async () => {
    const c = await mission();
    const { g, ac } = await withAc(c);
    g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#x' });
    await persistGraph(g, c);
    const { readEvents } = await import('../../template_project/.claude/ukit/runtime/mission/store.mjs');
    const n = readEvents(c.projectRoot, c.missionId).length;
    const a = await check(c); const b = await check(c);
    expect(b).toEqual(a);
    expect(readEvents(c.projectRoot, c.missionId).length).toBe(n);
  });

  // V5-09 #348
  it('a missing mission or unreadable state reports not-closable with a named status, never closable', async () => {
    const c = await setup('s1');
    const none = await closureCheck({ projectRoot: c.projectRoot, sessionKey: 'nobody' });
    expect(none.verdict).toBe('not-closable');
    const empty = await closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1' });
    expect(empty.verdict).toBe('not-closable');
    expect(empty.items).toContain('no requirements recorded');
  });
});
