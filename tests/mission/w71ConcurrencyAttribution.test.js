// V5-12: in-flight concurrency work stays attributable to its controller; heavy contention is observed with light work present.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { scheduleEvidence } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { measureOverlap } from '../../scripts/bench/v5-04-dispatch-overlap.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const hook = (c, payload, sid) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, payload: { session_id: sid ?? c.sessionKey, ...payload } });
const pre = (c, id, input = {}) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: true, ...input } });
const ev = (kind, id, ts, sessionKey, data = {}) => ({ kind, ts, sessionKey, data: { toolUseId: id, ...data } });

describe('V5-12 controller attribution and contention', () => {
  // V5-12 #90
  it('overlap measurement attributes in-flight work to the controller session that started it', () => {
    const events = [
      ev('dispatch', 'a1', 10, 'ctrlA'), ev('dispatch', 'a2', 11, 'ctrlA'), ev('dispatch', 'b1', 12, 'ctrlB'),
      ev('dispatch.end', 'a1', 50, 'ctrlA', { status: 'completed' }), ev('dispatch.end', 'a2', 51, 'ctrlA', { status: 'completed' }), ev('dispatch.end', 'b1', 52, 'ctrlB', { status: 'completed' }),
    ];
    const a = measureOverlap(events, { session: 'ctrlA' });
    const b = measureOverlap(events, { session: 'ctrlB' });
    expect(a.intervals.map((i) => i.toolUseId)).toEqual(['a1', 'a2']);
    expect(a.peakConcurrent).toBe(2);
    expect(b.intervals.map((i) => i.toolUseId)).toEqual(['b1']);
    expect(b.peakConcurrent).toBe(1);
    expect(measureOverlap(events).peakConcurrent).toBe(3); // unfiltered view is the union
  });

  // V5-12 #90
  it('an end reported by another controller does not close a dispatch it never started', () => {
    const events = [ev('dispatch', 'a1', 10, 'ctrlA'), ev('dispatch.end', 'a1', 20, 'ctrlB', { status: 'completed' })];
    const a = measureOverlap(events, { session: 'ctrlA' });
    expect(a.stillOpen).toBe(1);
    expect(a.completed).toBe(0);
  });

  // V5-12 #306
  it('heavy contention is observed with light work present: heavy denied, light admitted and still counted in peak concurrency', async () => {
    const c = await setup();
    await pre(c, 'h1', { description: 'yarn build', run_in_background: false });
    await pre(c, 'light', { description: 'explore the module' });
    await pre(c, 'h2', { description: 'yarn build' });
    const e = scheduleEvidence(c);
    const row = (id) => e.dispatchRows.find((r) => r.toolUseId === id);
    expect(row('h2')).toMatchObject({ outcome: 'denied', denial: { reason: 'heavy-cap', owner: 'h1' } });
    expect(row('light')).toMatchObject({ outcome: 'running-or-unrecorded-end', heavy: false, denial: null });
    expect(e.heavyCapHits.map((h) => h.toolUseId)).toEqual(['h2']);
    expect(e.peak.concurrency).toBe(2); // heavy owner + light work overlapped; the denied heavy never ran
    expect(e.heavy.admitted).toBe(1);
  });
});
