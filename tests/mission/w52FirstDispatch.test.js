// V5-02 wave-5: one durable Goal activation per task across racing first dispatches, isolation of an unrelated session
// Goal, and claimed worker effects that stay open until the authoritative result is observed and still current.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { dispatchStart, dispatchEnd, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const start = (c, sessionKey, id, extra = {}) => dispatchStart({ ...lib(c), sessionKey, toolUseId: id, description: `work ${id}`, ...extra });
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });

async function req(c, text, sessionKey = c.sessionKey) {
  const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text: text.slice(0, 60) });
  const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a'] });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  await persistGraph(g, c);
  return { rq, acId: ac.id };
}

describe('atomic first dispatch', () => {
  // V5-02 #241 #261
  it('racing first dispatches of one task produce exactly one durable Goal activation', async () => {
    const c = await setup('s1');
    await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1', text: 'Add the CSV export.' });
    const rs = await Promise.all(['w1', 'w2', 'w3', 'w4', 'w5'].map((id) => start(c, 's1', id)));
    expect(rs.every((r) => r.ok)).toBe(true);
    expect(new Set(rs.map((r) => r.goalId)).size).toBe(1);
    expect(rs.filter((r) => r.activated)).toHaveLength(1);
    expect(kinds(c, 'goal.activate')).toHaveLength(1);
    expect(kinds(c, 'dispatch')).toHaveLength(5);
    expect(goalStatus(c.projectRoot, c.missionId, 's1')).toMatchObject({ goalId: rs[0].goalId });
  });
  // V5-02 #261
  it('racing replays of the same host call produce one logical dispatch and one job', async () => {
    const c = await setup('s1');
    await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1', text: 'Add the CSV export.' });
    await Promise.all([1, 2, 3].map(() => start(c, 's1', 'w1', { background: true })));
    expect(kinds(c, 'dispatch')).toHaveLength(1);
    expect(kinds(c, 'job.start')).toHaveLength(1);
    expect(kinds(c, 'goal.activate')).toHaveLength(1);
  });
});

describe('an unrelated active Goal is preserved', () => {
  // V5-02 #301
  it('a distinct task in another session starts its own Goal and leaves the first untouched', async () => {
    const c = await setup('s1');
    await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1', text: 'Add the CSV export.' });
    const a = await start(c, 's1', 'a1', { background: true });
    await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's2', text: 'Fix the login typo.' });
    const b = await start(c, 's2', 'b1');
    expect(b.activated).toBe(true);
    expect(b.goalId).not.toBe(a.goalId);
    const g1 = goalStatus(c.projectRoot, c.missionId, 's1');
    expect(g1.goalId).toBe(a.goalId);
    expect(g1.dispatches.map((d) => [d.toolUseId, d.status])).toEqual([['a1', 'running']]);
    await dispatchEnd({ ...lib(c), sessionKey: 's2', toolUseId: 'b1', status: 'completed' });
    expect(goalStatus(c.projectRoot, c.missionId, 's1').dispatches[0].status).toBe('running');
    expect(kinds(c, 'goal.activate').map((e) => e.data.sessionKey).sort()).toEqual(['s1', 's2']);
  });
});

describe('claimed worker effects stay open until observed and current', () => {
  // V5-02 #338
  it('a running background worker keeps closure open even when the proof already exists', async () => {
    const c = await setup('s1');
    const one = await req(c, 'Add the CSV export.');
    await start(c, 's1', 'w1', { background: true });
    await mutateGraph(lib(c), (g) => g.recordEvidence(one.acId, { missionId: c.missionId, kind: 'test', ref: 'ok' }));
    const open = await check(c);
    expect(open.verdict).toBe('not-closable');
    expect(open.openJobs.map((j) => j.id)).toEqual(['w1']);
    expect(open.items).toContain('open job w1');
    // the host launch acknowledgment is not the worker result: the effect stays open
    expect(await dispatchEnd({ ...lib(c), sessionKey: 's1', toolUseId: 'w1', status: 'completed' })).toEqual({ ok: true, skipped: 'background-launch-ack' });
    expect((await check(c)).items).toContain('open job w1');
    // the authoritative completion notification closes it
    await dispatchEnd({ ...lib(c), sessionKey: 's1', toolUseId: 'w1', status: 'completed', force: true });
    const after = await check(c);
    expect(after.items).toEqual([]);
    expect(after.verdict).toBe('closable');
  });
  // V5-02 #335 #337
  it('a corrective change after the worker proof invalidates that proof instead of reusing it', async () => {
    const c = await setup('s1');
    const file = path.join(c.projectRoot, 'src/a.js');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'v1');
    const one = await req(c, 'Add the CSV export.');
    await start(c, 's1', 'w1');
    await mutateGraph(lib(c), (g) => g.recordEvidence(one.acId, { missionId: c.missionId, kind: 'test', ref: 'worker ok', files: ['src/a.js'] }));
    await dispatchEnd({ ...lib(c), sessionKey: 's1', toolUseId: 'w1', status: 'completed' });
    expect((await check(c)).verdict).toBe('closable');
    fs.writeFileSync(file, 'v2 corrective fix');
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.stale).toEqual([{ id: one.rq.id, files: ['src/a.js'] }]);
    await mutateGraph(lib(c), (g) => g.recordEvidence(one.acId, { missionId: c.missionId, kind: 'test', ref: 'rerun ok', files: ['src/a.js'] }));
    expect((await check(c)).verdict).toBe('closable');
  });
});
