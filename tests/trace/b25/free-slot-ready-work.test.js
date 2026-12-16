// @test-size small
// Proves a freed dispatch slot is followed by a Stop continuation that starts the next ready milestone with no owner prompt. 1 case.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, planned, stopOnce, verdictOf, A } from '../../mission/w161GateLoopHarness.js';
import { dispatchStart, dispatchEnd } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { updateMilestone } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);

describe('free-slot-ready-work', () => {
  it('free-slot-ready-work: a freed slot lets the next ready milestone start through the Stop continuation without any owner prompt', async () => {
    const c = await planned([{ id: 'M1', title: 'first slice', status: 'in_progress' }, { id: 'M2', title: 'second slice' }]);
    const d = (id) => dispatchStart({ ...A(c), sessionKey: c.sessionKey, toolUseId: id, background: false, cap: 1 });
    expect((await d('d1')).overCap).toBeUndefined();
    // the slot is full: the second dispatch is refused and the plan still points at the running first milestone
    expect((await d('d2')).overCap).toBe(true);
    expect((await stopOnce(c)).reason).toMatch(/next \(milestone\): Continue M1: first slice/);
    // the first slice finishes: the slot frees and its milestone completes
    await dispatchEnd({ ...A(c), sessionKey: c.sessionKey, toolUseId: 'd1', status: 'completed' });
    await updateMilestone({ ...A(c), id: 'M1', status: 'done' });
    const o = await stopOnce(c);
    expect(verdictOf(o)).toBe('block');
    expect(o.reason).toMatch(/next \(milestone\): Start M2: second slice/);
    expect(o.reason).not.toMatch(/\?|approv|confirm|permission|may I|should I/i);
    expect(o.waitingOn).toBeUndefined();
    // the free slot admits the ready work on the retry, again with no refusal
    expect((await d('d3')).overCap).toBeUndefined();
  });
});
