// @test-size small
// Proves, in one real temp mission, that the requirement crosswalk, milestone progress, requirement-bound evidence and blockers all
// live in the EXISTING mission record (events journal + plan fold) and add no side file. Cases: 1.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, missionOf, events, writeJson, WORK } from './_e-helpers.js';
import { readPlan, nextStep } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { missionDir } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

describe('the existing task or handoff representation carries crosswalk, progress, evidence and blockers', () => {
  it('[sentence-038] requirement to task and AC crosswalk, milestone progress, bound evidence and a blocker shown by nextStep, with no side file', async () => {
    const root = mkRoot(); const A = cliAs(root, 'ownerA');
    await A('capture', WORK);
    const mid = missionOf(root);
    const filesAfterCapture = new Set(fs.readdirSync(missionDir(root, mid)));
    // crosswalk: each master requirement links to its task and AC inside the mission record
    const tasks = events(root, 'task.add').map((e) => e.data.task);
    const acs = events(root, 'ac.add').map((e) => e.data.ac);
    expect(tasks.map((t) => [t.reqIds[0], t.id, t.acIds[0]])).toEqual([['R-1', 'T-1', 'AC-1'], ['R-2', 'T-2', 'AC-2']]);
    expect(acs.map((a) => [a.reqId, a.taskId, a.id])).toEqual([['R-1', 'T-1', 'AC-1'], ['R-2', 'T-2', 'AC-2']]);
    // progress: the plan carries the milestone status and its note
    await A('plan', 'set', writeJson(root, 'p.json', { objective: 'export', milestones: [{ id: 'M1', title: 'impl' }, { id: 'M2', title: 'ship' }] }));
    expect((await A('plan', 'milestone', 'M1', 'done', 'export landed')).code).toBe(0);
    const st = readPlan(root, mid);
    expect(st.milestones.map((m) => [m.id, m.status, m.note])).toEqual([['M1', 'done', 'export landed'], ['M2', 'pending', '']]);
    // evidence: bound to the requirement, task revision and environment through the AC
    expect((await A('verify', 'AC-1', 'review', 'owner reviewed export')).code).toBe(0);
    const upd = events(root, 'ac.update').find((e) => e.data.id === 'AC-1').data.evidence;
    expect(upd).toMatchObject({ kind: 'review', ref: 'owner reviewed export', reqId: 'R-1', taskId: 'T-1', taskRevision: 1, missionId: mid });
    // blocker: set through the plan, shown by nextStep, kept in the journal
    expect((await A('plan', 'blocker', 'set', 'creds', 'npm token missing', 'owner runs npm login')).code).toBe(0);
    const step = nextStep(readPlan(root, mid));
    expect(step).toMatchObject({ kind: 'blocked', blockers: [{ id: 'creds', cause: 'npm token missing', prerequisite: 'owner runs npm login' }] });
    expect(events(root, 'planblocker.set')[0].data).toMatchObject({ id: 'creds' });
    // no side file: nothing named for the crosswalk, progress, evidence or blockers was created
    const files = fs.readdirSync(missionDir(root, mid));
    expect(files.filter((f) => /blocker|crosswalk|progress|evidence|handoff/i.test(f))).toEqual([]);
    const added = files.filter((f) => !filesAfterCapture.has(f));
    expect(added.every((f) => /-fold\.json$|^claims$/.test(f))).toBe(true);
    expect(fs.existsSync(path.join(root, 'crosswalk.json'))).toBe(false);
  });
});
