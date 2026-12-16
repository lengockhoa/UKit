// @test-size small
// Proves a background job holding the dispatch cap makes Stop wait (no new work), and the job end that frees the slot makes the real Stop continuation start the ready milestone with no owner prompt. 1 case.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, planned, stopOnce, verdictOf, readPlan, A } from '../../mission/w161GateLoopHarness.js';
import { dispatchStart, dispatchEnd } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';

afterEach(cleanRoots);

describe('free-slot-ready-work', () => {
  it('free-slot-ready-work: the job end that frees the cap slot makes Stop start the ready milestone with no owner prompt', async () => {
    // M0 is independent ready work; M1 is gated by the background job. No milestone is ever marked done by this test.
    const c = await planned([{ id: 'M0', title: 'independent prep' }, { id: 'M1', title: 'gated slice' }]);
    const d = (id, background) => dispatchStart({ ...A(c), sessionKey: c.sessionKey, toolUseId: id, background, description: 'M1', cap: 1 });
    expect((await d('bg1', true)).jobStarted).toBe(true);
    // the cap is held by the running background job: a second dispatch is refused
    expect((await d('d2', false)).overCap).toBe(true);
    // Stop waits on the job: it neither blocks nor names work to start while the slot is held
    const held = await stopOnce(c);
    expect(held.decision).not.toBe('block');
    expect(held.waitingOn).toBe('bg1');
    expect(held.reason).toBeUndefined();
    expect(readPlan(c.projectRoot, c.missionId).milestones.map((m) => m.status)).toEqual(['pending', 'pending']);
    // the job ends (host task-notification): the slot frees
    await dispatchEnd({ ...A(c), sessionKey: c.sessionKey, toolUseId: 'bg1', status: 'completed', force: true });
    const o = await stopOnce(c);
    expect(verdictOf(o)).toBe('block');
    expect(o.reason).toMatch(/next \(milestone\): Start M0: independent prep/);
    expect(o.reason).not.toMatch(/\?|approv|confirm|permission|may I|should I/i);
    expect(o.waitingOn).toBeUndefined();
    // the freed slot admits the ready work with no refusal
    expect((await d('d3', false)).overCap).toBeUndefined();
  });
});
