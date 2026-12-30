// @test-size medium
// V5-09 (wave 16, N=1) #243: restore compares the recorded root, controller lease and host observation with the current ones.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, mkRoot } from './_wp3-helpers.js';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { acquireController, releaseController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { setPlan, startJob, reconcile, readPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const restore = (c, sessionKey = 's1', git = {}) => renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey, git });
const first = (r) => r.text.split('\n')[0];

describe('root, controller and host observations are compared at restore', () => {
  // V5-09 #243
  it('with no lease and an unchanged root there is nothing to reconcile', async () => {
    const c = await setup();
    expect((await restore(c)).text).not.toMatch(/RECONCILE BEFORE MUTATING/);
  });

  // V5-09 #243
  it('an active controller lease held by another session is named with its generation; the holder itself sees no mismatch', async () => {
    const c = await setup();
    const lease = await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'other-session' });
    expect(lease.ok).toBe(true);
    expect(first(await restore(c, 's1'))).toMatch(/^RECONCILE BEFORE MUTATING: controller lease held by other-session \(generation 1\), not by this session\./);
    expect((await restore(c, 'other-session')).text).not.toMatch(/controller lease held/);
  });

  // V5-09 #243
  it('a released lease is not a mismatch (the holder gave it up)', async () => {
    const c = await setup();
    await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'other-session' });
    await releaseController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'other-session' });
    expect((await restore(c, 's1')).text).not.toMatch(/controller lease held/);
  });

  // V5-09 #243
  it('the root, controller and host axes are listed together in one reconcile line', async () => {
    const c = await setup();
    const a = path.join(c.projectRoot, '.ukit', 'storage', 'mission', 'active.json');
    const j = JSON.parse(fs.readFileSync(a, 'utf8'));
    fs.writeFileSync(a, JSON.stringify({ ...j, repoRoot: mkRoot() }));
    await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'other-session' });
    const r = await restore(c, 's1', { repoRoot: c.projectRoot, head: 'bbbbbbb', branch: 'dev' });
    const lines = r.text.split('\n').filter((l) => l.startsWith('RECONCILE BEFORE MUTATING'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/repository root differs from mission repository; controller lease held by other-session/);
  });

  // V5-09 #243
  it('host observation: a job recorded running that the host no longer lists is a named mismatch with its own recovery action', async () => {
    const c = await setup();
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'x', milestones: [{ id: 'M1', title: 't' }] });
    await startJob({ projectRoot: c.projectRoot, missionId: c.missionId, jobId: 'j1', kind: 'verify', hostId: 'host-1' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(reconcile(st, { liveJobIds: ['host-1'] }).mismatches).toEqual([]);
    const r = reconcile(st, { liveJobIds: [] });
    expect(r.mismatches).toEqual(['job j1 (verify) recorded running but not live in this host']);
    expect(r.actions[0]).toMatch(/ukit mission plan job end j1 failure/);
  });
});
