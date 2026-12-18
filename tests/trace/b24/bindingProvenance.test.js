// @test-size small
// b24 lane E: a same-task binding (session -> mission -> goal/dispatch/evidence) is reused only when owner, project and task
// provenance verify; each mismatch is refused or reported (V5-02:103). 5 cases on the real store, goal, restore and graph modules.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, mkRoot, loadGraph, persistGraph } from '../../mission/_wp3-helpers.js';
import { dispatchStart, dispatchEnd, goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { ensureMission, missionDir } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { renderRestore } from '../../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';

afterEach(cleanRoots);
const activeFile = (root) => path.join(root, '.ukit', 'storage', 'mission', 'active.json');
const patchActive = (root, fn) => { const a = JSON.parse(fs.readFileSync(activeFile(root), 'utf8')); fs.writeFileSync(activeFile(root), JSON.stringify(fn(a) || a)); };
const restore = (c, sessionKey, repoRoot) => renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey, git: { repoRoot } });
async function launched() {
  const c = await setup('sess-A');
  await dispatchStart({ ...c, toolUseId: 'tu-1', description: 'implement export' });
  return c;
}

describe('same-task binding reuse needs verified owner, project and task provenance', () => {
  it('[b24-103-ok] the same owner, project and task reuse the original mission and goal and restore reports no mismatch', async () => {
    const c = await launched();
    const goal = goalStatus(c.projectRoot, c.missionId, 'sess-A');
    expect(goal.goalId).toMatch(/^G-/);
    expect(ensureMission({ projectRoot: c.projectRoot, sessionKey: 'sess-A' })).toEqual({ missionId: c.missionId, created: false });
    expect(goalStatus(c.projectRoot, c.missionId, 'sess-A').goalId).toBe(goal.goalId);
    expect((await restore(c, 'sess-A', c.projectRoot)).mismatches).toEqual([]);
  });
  it('[b24-103-owner] another owner (session) does not inherit the goal and cannot end or reuse the first session dispatch', async () => {
    const c = await launched();
    expect(goalStatus(c.projectRoot, c.missionId, 'sess-B')).toBeNull();
    expect(await dispatchEnd({ ...c, toolUseId: 'tu-1', status: 'completed', sessionKey: 'sess-B' })).toMatchObject({ ok: false, reason: 'foreign-dispatch', ownerSession: 'sess-A' });
    expect(goalStatus(c.projectRoot, c.missionId, 'sess-A').dispatches.find((d) => d.toolUseId === 'tu-1').status).toBe('running');
  });
  it('[b24-103-project] a different project root is reported as a mismatch before any reuse', async () => {
    const c = await launched();
    const r = await restore(c, 'sess-A', mkRoot());
    expect(r.mismatches).toEqual(['repository root differs from mission repository']);
    expect(r.text).toMatch(/^RECONCILE BEFORE MUTATING: repository root differs/);
  });
  it('[b24-103-task] a session bound to another task (mission) is reported, and a binding to a vanished task is not reused', async () => {
    const c = await launched();
    patchActive(c.projectRoot, (a) => { a.sessions['sess-A'].missionId = 'M-elsewhere'; });
    expect((await restore(c, 'sess-A', c.projectRoot)).mismatches).toEqual(['session sess-A is bound to M-elsewhere']);
    // the bound mission has no directory: the stale binding is not reused, the session joins the verified active mission
    expect(fs.existsSync(missionDir(c.projectRoot, 'M-elsewhere'))).toBe(false);
    expect(ensureMission({ projectRoot: c.projectRoot, sessionKey: 'sess-A' }).missionId).toBe(c.missionId);
  });
  it('[b24-103-evidence] proof carrying another mission or another task identity is never bound to this task', async () => {
    const c = await setup('sess-A');
    const p = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: 'Add the export button to the report page.' });
    const g = await loadGraph(c);
    const rq = g.addRequirement({ promptId: p.prompt.promptId, text: 'Add the export button' });
    const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a.js'] });
    const ac = g.addAc({ taskId: t.id, reqId: rq.id });
    expect(g.recordEvidence(ac.id, { kind: 'test', ref: 'r1', missionId: 'M-other' })).toBe(false);
    expect(g.lastRejection).toBe('foreign-mission');
    expect(g.recordEvidence(ac.id, { kind: 'test', ref: 'r2', taskId: 'T-99' })).toBe(false);
    expect(g.lastRejection).toBe('foreign-task');
    expect(g.recordEvidence(ac.id, { kind: 'test', ref: 'r3', missionId: c.missionId, taskId: t.id })).toBe(true); // verified provenance is reused
    await persistGraph(g, c);
  });
});
