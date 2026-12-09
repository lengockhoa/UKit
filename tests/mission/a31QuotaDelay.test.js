// A31 (V5-19): a mission driven through quota failure -> wait -> recovery records the delay automatically (fake clock).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { dispatchStart, dispatchEnd } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { summarizeMissionDelays, openAutoDelays } from '../../template_project/.claude/ukit/runtime/mission/delay.mjs';

afterEach(() => { vi.restoreAllMocks(); cleanRoots(); });
let clock = 1_800_000_000_000;
const at = (t) => { clock = t; };
const run = async (c, id, status, resultText = '') => {
  await dispatchStart({ ...c, engine: 'claude', toolUseId: id, description: `job ${id}`, subagentType: 'general', tier: 'code' });
  return dispatchEnd({ ...c, toolUseId: id, status, resultText });
};

describe('A31 automatic quota delay', () => {
  it('quota failure -> wait -> recovery totals the delay by reason from the journal', async () => {
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const c = await setup();
    at(1_800_000_000_000);
    await run(c, 't1', 'failed', 'Error: usage limit reached, quota exceeded');
    expect(openAutoDelays(c.projectRoot, c.missionId)).toEqual(['auto-quota:t1']);
    expect(summarizeMissionDelays(c.projectRoot, c.missionId).openIntervals).toBe(1);
    at(1_800_000_090_000);
    await run(c, 't2', 'completed');
    expect(openAutoDelays(c.projectRoot, c.missionId)).toEqual([]);
    const r = summarizeMissionDelays(c.projectRoot, c.missionId);
    expect(r.openIntervals).toBe(0);
    expect(r.delayMs.byReason).toEqual({ quota: 90000 });
    expect(r.delayMs.total).toBe(90000);
  });
  it('a non-capacity failure opens no delay and a second capacity failure does not stack', async () => {
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const c = await setup();
    await run(c, 'a', 'failed', 'tests red');
    expect(summarizeMissionDelays(c.projectRoot, c.missionId).intervals).toHaveLength(0);
    await run(c, 'b', 'failed', '429 too many requests');
    await run(c, 'b2', 'failed', 'rate limit hit');
    expect(openAutoDelays(c.projectRoot, c.missionId)).toHaveLength(2);
    at(clock + 5000);
    await run(c, 'ok', 'completed');
    const r = summarizeMissionDelays(c.projectRoot, c.missionId);
    expect(r.openIntervals).toBe(0);
    expect(r.intervals.every((i) => i.reason === 'quota')).toBe(true);
  });
});
