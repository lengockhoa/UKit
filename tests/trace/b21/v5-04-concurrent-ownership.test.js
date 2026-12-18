// b21 lane 1: concurrent access to path (shared config) ownership and to the task fence / host cancellation / controller
// transfer, resolved by the mission lock and the controller lease on the real runtime (shared by all three hosts).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { dispatchStart, dispatchEnd, goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { acquireController, controllerStatus } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const say = (c, prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, hook_event_name: 'UserPromptSubmit', prompt } });
const start = (c, id, more = {}) => dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: id, description: `edit ${id}`, ...more });
const evs = (c, kind) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === kind);

describe('concurrent writers of one path resolve to a single owner', () => {
  it('[V5-04:136][V5-04:142] racing write dispatches that all declare the shared config file admit exactly one owner, the rest are refused naming that owner, disjoint files run in parallel, and the next writer is admitted only after the owner ends', async () => {
    const c = await setup();
    await say(c, 'Update the shared configuration and the two feature modules.');
    const cfgIds = ['c1', 'c2', 'c3', 'c4', 'c5'];
    const res = await Promise.all([
      ...cfgIds.map((id) => start(c, id, { files: ['config/app.json', `src/${id}.js`] })),
      start(c, 'free1', { files: ['src/free1.js'] }),
      start(c, 'free2', { files: ['src/free2.js'] }),
    ]);
    const cfgRes = res.slice(0, cfgIds.length);
    const owners = cfgIds.filter((_, i) => !cfgRes[i].fileConflict);
    expect(owners).toHaveLength(1);
    const owner = owners[0];
    for (const [i, r] of cfgRes.entries()) {
      if (cfgIds[i] === owner) continue;
      expect(r).toMatchObject({ fileConflict: true, owner, file: 'config/app.json' });
    }
    // disjoint writers are not serialized behind the config owner
    expect(res.slice(cfgIds.length).every((r) => r.ok && !r.fileConflict)).toBe(true);
    const run = () => goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running').map((d) => d.toolUseId).sort();
    expect(run()).toEqual([owner, 'free1', 'free2'].sort());
    expect(evs(c, 'dispatch.end').filter((e) => e.data.reason === 'file-conflict')).toHaveLength(cfgIds.length - 1);
    // still owned -> refused; owner ends -> the next writer of that file is admitted
    expect(await start(c, 'c6', { files: ['config/app.json'] })).toMatchObject({ fileConflict: true, owner });
    expect((await dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: owner, sessionKey: c.sessionKey, status: 'completed' })).ok).toBe(true);
    const next = await start(c, 'c7', { files: ['config/app.json'] });
    expect(next.ok).toBe(true);
    expect(next.fileConflict).toBeUndefined();
  });
});

describe('concurrent task fence, host cancellation and ownership transfer', () => {
  it('[V5-02:197] an owner STOP, a host cancellation of a running worker and two sessions taking over the expired controller lease race to one consistent state: one stop, one end for the worker, one new controller, and the fence survives the transfer', async () => {
    const c = await setup('s1');
    await say(c, 'Review every module of the reports service.');
    const t0 = Date.now();
    const lease = await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1', ttlMs: 60000, now: t0 });
    expect(lease).toMatchObject({ ok: true, generation: 1 });
    for (const id of ['w1', 'w2']) expect((await start(c, id, { controllerGeneration: 1, background: false })).ok).toBe(true);
    const later = controllerStatus(c.projectRoot, c.missionId).heartbeat + 60001; // s1's lease (renewed by each start) has expired at this instant
    const [, cancel, g2, g3] = await Promise.all([
      say(c, 'stop'),
      dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'w1', sessionKey: 's1', status: 'killed', force: true }),
      acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's2', now: later }),
      acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's3', now: later }),
    ]);
    expect(cancel.ok).toBe(true);
    // exactly one session took ownership, with one generation bump
    const winners = [['s2', g2], ['s3', g3]].filter(([, g]) => g.ok);
    expect(winners).toHaveLength(1);
    const [winner, grant] = winners[0];
    expect(grant).toMatchObject({ generation: 2, tookOver: true });
    expect(controllerStatus(c.projectRoot, c.missionId, { now: later })).toMatchObject({ owner: winner, generation: 2, active: true });
    // one stop and exactly one terminal record for the cancelled worker
    expect(evs(c, 'goal.stop')).toHaveLength(1);
    expect(evs(c, 'dispatch.end').filter((e) => e.data.toolUseId === 'w1')).toHaveLength(1);
    const g = goalStatus(c.projectRoot, c.missionId, 's1');
    expect(g.stopped).toBeTruthy();
    expect(g.dispatches.find((d) => d.toolUseId === 'w2')).toMatchObject({ status: 'running', stopRequested: true });
    // the new controller inherits the fence: its start is refused by the owner STOP
    const fenced = await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: winner, toolUseId: 'n1', controllerGeneration: 2, now: later + 1 });
    expect(fenced.ownerStop).toBe(true);
    // the previous controller's generation is fenced out
    const old = await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1', toolUseId: 'o1', controllerGeneration: 1, now: later + 1 });
    expect(old).toMatchObject({ ok: false, controllerHeld: true });
  });
});
