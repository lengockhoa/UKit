// Wave 6 (N=1): V5-05 Director keeps the combined outcome on the start and resume paths; independent work continues.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { goalStatus, stopGoal, resumeGoal, closeGoal } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';

afterEach(cleanRoots);
const CFG = { orchestration: {} };
const pre = (c, id, prompt = 'Implement the change in app.js and add a unit test') => dispatchStep({ projectRoot: c.projectRoot, config: CFG, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: { description: id, prompt, run_in_background: true } } });
const base = (c, sessionKey) => ({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey });

describe('Director controller on resume', () => {
  // V5-05 #47
  it('a session that is not the controller can neither resume nor close the goal', async () => {
    const c = await setup('dir');
    await pre(c, 'a');
    await stopGoal(base(c, 'dir'));
    expect((await acquireController({ ...base(c, 'other') })).ok).toBe(true);
    expect(await resumeGoal(base(c, 'dir'))).toMatchObject({ ok: false, resumed: false, reason: 'controller-held' });
    expect(goalStatus(c.projectRoot, c.missionId, 'dir').stopped).toBeTruthy();
    expect(await closeGoal(base(c, 'dir'))).toMatchObject({ ok: false, closed: false, reason: 'controller-held' });
  });
  // V5-05 #47
  it('the Director itself resumes the goal and keeps the same goal id', async () => {
    const c = await setup('dir');
    await pre(c, 'a');
    const before = goalStatus(c.projectRoot, c.missionId, 'dir').goalId;
    await acquireController({ ...base(c, 'dir') });
    await stopGoal(base(c, 'dir'));
    expect(await resumeGoal(base(c, 'dir'))).toMatchObject({ ok: true, resumed: true });
    const g = goalStatus(c.projectRoot, c.missionId, 'dir');
    expect(g.stopped).toBeFalsy();
    expect(g.goalId).toBe(before);
  });
  // V5-05 #47
  it('a resume carrying a superseded generation is refused and the goal stays stopped', async () => {
    const c = await setup('dir');
    await pre(c, 'a');
    const first = await acquireController({ ...base(c, 'dir') });
    await stopGoal(base(c, 'dir'));
    const r = await resumeGoal({ ...base(c, 'dir'), controllerGeneration: first.generation + 5 });
    expect(r).toMatchObject({ ok: false, resumed: false, reason: 'stale-generation' });
    expect(goalStatus(c.projectRoot, c.missionId, 'dir').stopped).toBeTruthy();
  });
  // V5-05 #13
  it('a stopped dispatch is settled on resume while an independent dispatch keeps its own status', async () => {
    const c = await setup('dir');
    await pre(c, 'a');
    await acquireController({ ...base(c, 'dir') });
    await stopGoal(base(c, 'dir'));
    await resumeGoal(base(c, 'dir'));
    await pre(c, 'b');
    const g = goalStatus(c.projectRoot, c.missionId, 'dir');
    const by = Object.fromEntries(g.dispatches.map((d) => [d.toolUseId, d.status]));
    expect(by.a).toBe('killed');
    expect(by.b).toBe('running');
  });
});
