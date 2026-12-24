// @test-size medium
// V5-04 admission on the real dispatch step: host capabilities, resource state, lower limit mid-run, eight concurrent children.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { dispatchEnd, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { scheduleEvidence } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const pre = (c, id, config, input = {}, more = {}) => dispatchStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: true, ...input }, ...more } });
const disp = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id).data;
const running = (c) => goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running').length;

describe('V5-04 host capabilities and bounds at admission', () => {
  // V5-04 #42
  it('the admitted dispatch records the actual host, task cap, the bound that controls it and the machine resource state', async () => {
    const c = await setup();
    const config = { orchestration: { maxConcurrentSubagents: 5, hostSubagentLimits: { omp: 2 } } };
    await pre(c, 'a', config, {}, { ukit_harness: 'omp' });
    const d = disp(c, 'a');
    expect(d).toMatchObject({ host: 'omp', cap: 2, capBound: 'host:omp' });
    expect(d.resources.source).toBe('controller-host');
    expect(d.resources.cpus).toBeGreaterThan(0);
    expect(d.resources.totalMemMb).toBeGreaterThan(d.resources.freeMemMb - 1);
    expect(Number.isFinite(d.resources.load1)).toBe(true);
    await pre(c, 'b', config, {}, { ukit_harness: 'claude' });
    expect(disp(c, 'b')).toMatchObject({ host: 'claude', cap: 5, capBound: 'config' });
  });

  // V5-04 #306
  it('a lower host limit applied mid-run denies new children until enough finish, then scheduling resumes', async () => {
    const c = await setup();
    const wide = { orchestration: { maxConcurrentSubagents: 4 } };
    for (const id of ['a', 'b', 'c']) expect((await pre(c, id, wide)).verdict ?? null).toBeNull();
    const narrow = { orchestration: { maxConcurrentSubagents: 4, hostSubagentLimits: { claude: 2 } } };
    const denied = await pre(c, 'd', narrow);
    expect(denied.overCap).toBe(true);
    expect(denied.verdict.permissionDecisionReason).toContain('claude host limit');
    expect(denied).toMatchObject({ running: 3, cap: 2, capBound: 'host:claude' });
    expect(running(c)).toBe(3);
    for (const id of ['a', 'b']) await dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: id, force: true });
    expect((await pre(c, 'e', narrow)).overCap).toBeUndefined();
    expect(running(c)).toBe(2);
    expect((await pre(c, 'f', narrow)).overCap).toBe(true);
  });
});

describe('V5-04 eight concurrent children with recorded peak and resource state', () => {
  // V5-04 #242
  it('eight launches fired concurrently through the real hook step are all admitted and a ninth is denied', async () => {
    const c = await setup();
    const ids = Array.from({ length: 8 }, (_, i) => `w${i}`);
    const fire = (id, i) => pre(c, id, null, { files: [`src/f${i}.js`] });
    let rs = await Promise.all(ids.map(fire));
    // Under host load a launch can miss the 600 ms mission-lock budget: that is the documented fail-open
    // (ok:false, reason 'busy' from the async lock or 'lock', no verdict, nothing recorded), never a denial. Such launches are re-sent,
    // together until at least half of them got in side by side and then one after the other, so that a busy machine cannot keep
    // them out for ever while the admission still has to work for launches that really meet.
    for (const r of rs) if (!r.ok) expect(['busy', 'lock']).toContain(r.reason);
    for (const r of rs) if (!r.ok) expect(r.verdict).toBeUndefined();
    for (let n = 0; n < 12 && rs.filter((r) => r.ok).length < 4; n += 1) rs = await Promise.all(rs.map((r, i) => (r.ok ? r : fire(ids[i], i))));
    expect(rs.filter((r) => r.ok).length, 'admitted while launches met').toBeGreaterThanOrEqual(4);
    for (let n = 0; n < 40 && rs.some((r) => !r.ok); n += 1) {
      const i = rs.findIndex((r) => !r.ok);
      expect(['busy', 'lock']).toContain(rs[i].reason);
      rs[i] = await fire(ids[i], i);
    }
    expect(rs.every((r) => r.ok && !r.overCap && !r.fileConflict)).toBe(true);
    expect(running(c)).toBe(8);
    const ninth = await pre(c, 'w8', null, { files: ['src/f8.js'] });
    expect(ninth).toMatchObject({ overCap: true, running: 8, cap: 8 });
    expect(running(c)).toBe(8);
  });

  // V5-04 #247
  it('the evidence peak names host, concurrency and the resource state captured when the peak was reached', async () => {
    const c = await setup();
    const res = { load1: 3.5, freeMemMb: 2048, totalMemMb: 16384, cpus: 10 };
    const { dispatchStart } = await import('../../template_project/.claude/ukit/runtime/mission/goal.mjs');
    const T = 1_800_000_000_000;
    for (let i = 0; i < 4; i++) await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, engine: 'codex', toolUseId: `p${i}`, cap: 8, resources: { ...res, load1: 1 + i }, now: T + i });
    const ev = scheduleEvidence(c);
    expect(ev.peak.concurrency).toBe(4);
    expect(ev.peak.at).toBe(T + 3);
    expect(ev.peak.resources).toEqual({ load1: 4, freeMemMb: 2048, totalMemMb: 16384, cpus: 10 });
    expect(ev.dispatchRows.every((r) => r.host === 'codex')).toBe(true);
    expect(ev.dispatchRows[0].resources.load1).toBe(1);
  });

  // V5-04 #247
  it('a journal without recorded resources reports UNKNOWN for the peak resource state, never an estimate', () => {
    const empty = scheduleEvidence({ projectRoot: '/nonexistent-w153', missionId: 'none' });
    expect(empty.peak).toEqual({ concurrency: 0, at: 'UNKNOWN', resources: 'UNKNOWN' });
  });
});
