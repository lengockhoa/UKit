// @test-size medium
// V5-01 w13 lane 2: original replay and recognized open work after an actual session change (restore in a different
// session key), the preserved behaviour that open workers are awaited and never relaunched, and the stopped-goal states.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { MASTER, send, dispatch, gs } from './w132ReevaluationHarness.js';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { stopGoal, resumeGoal } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const restoreAs = (c, sessionKey) => renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey });
const cli = async (c, sessionKey, ...argv) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey }); return lines.join('\n'); };

describe('replay and recognized open work after a session change', () => {
  // V5-01 #400
  it('a fresh session restore names the original prompt, the exact observed dispatch id and the raw resolver for the original', async () => {
    const c = await setup();
    await send(c, MASTER);
    await dispatch(c, 'toolu_obs_77', { task_id: 'T-1' });
    const r = await restoreAs(c, 'brand-new-session');
    expect(r.text).toContain('objective P-1: Add a CSV export to the reports page.');
    expect(r.text).toMatch(/- toolu_obs_77 \[running, background\] T-1 r1: worker toolu_obs_77/);
    expect(r.text).toContain('raw <P- id>');
    expect(r.text).toContain('[from a previous session]');
    const raw = await cli(c, 'brand-new-session', 'raw', 'P-1');
    expect(raw).toBe(MASTER);
  });
  // V5-01 #392
  it('the open worker is recognised as awaited, never relaunched: replaying its dispatch from the new session adds no second launch', async () => {
    const c = await setup();
    await send(c, MASTER);
    await dispatch(c, 'toolu_a', { task_id: 'T-1' });
    const r = await restoreAs(c, 'new-session');
    expect(r.text).toContain('await its result (do not relaunch)');
    expect(gs(c).dispatches).toHaveLength(1);
    await dispatch(c, 'toolu_a', { task_id: 'T-1' });
    expect(gs(c).dispatches.map((d) => d.toolUseId)).toEqual(['toolu_a']);
    expect(gs(c).openJobs).toHaveLength(1);
  });
  // V5-01 #392
  it('a stopped goal is restored with the stop-requested disposition instead of the await instruction, and resume reopens it', async () => {
    const c = await setup();
    await send(c, MASTER);
    await dispatch(c, 'toolu_b', { task_id: 'T-1' });
    await stopGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    const r = await restoreAs(c, c.sessionKey);
    expect(r.text).toContain('[STOPPED]');
    expect(r.text).toContain('stop requested: confirm it ended');
    expect(r.text).not.toContain('await its result');
    await resumeGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(gs(c).stopped).toBeNull();
    expect(gs(c).dispatches.find((d) => d.toolUseId === 'toolu_b').status).toBe('killed');
  });
});
