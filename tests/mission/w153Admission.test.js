// @test-size medium
// V5-04 admission on the real dispatch step: host capabilities, resource state, lower limit mid-run, eight concurrent children.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { dispatchEnd, goalStatus, hostSubagentCapabilities } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { scheduleEvidence } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const pre = (c, id, config, input = {}, more = {}) => dispatchStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: true, ...input }, ...more } });
const disp = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id).data;
const running = (c) => goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running').length;

describe('V5-04 host capabilities and bounds at admission', () => {
  // V5-04 #26
  it('identifies each host adapter with its real admission channel and the Codex no-hook limitation', () => {
    const caps = hostSubagentCapabilities({ orchestration: { maxConcurrentSubagents: 6, hostSubagentLimits: { codex: 2 } } });
    expect(Object.keys(caps).sort()).toEqual(['claude', 'codex', 'omp']);
    expect(caps.claude.admission).toContain('PreToolUse hook');
    expect(caps.omp.admission).toContain('batch tasks[]');
    expect(caps.codex.admission).toContain('multi_agent launches are not intercepted');
    expect(caps.codex.hooks).toBe(false);
    expect(caps.claude.hooks).toBe(true);
    expect(caps.codex).toMatchObject({ taskCap: 6, hostLimit: 2, effectiveCap: 2, bound: 'host:codex' });
    expect(caps.omp).toMatchObject({ hostLimit: null, effectiveCap: 6, bound: 'config' });
  });

  // V5-04 #41
  it('per-engine supported limits default to the hard maximum of eight and a host limit above the task cap is ignored', () => {
    const caps = hostSubagentCapabilities(null);
    for (const h of ['claude', 'codex', 'omp']) expect(caps[h]).toMatchObject({ effectiveCap: 8, bound: 'max', hostLimit: null });
    const high = hostSubagentCapabilities({ orchestration: { maxConcurrentSubagents: 3, hostSubagentLimits: { omp: 7 } } });
    expect(high.omp).toMatchObject({ hostLimit: 7, effectiveCap: 3, bound: 'config' });
  });

  // V5-04 #42
  it('the admitted dispatch records the actual host, task cap, the bound that controls it and the machine resource state', async () => {
    const c = await setup();
    const config = { orchestration: { maxConcurrentSubagents: 5, hostSubagentLimits: { omp: 2 } } };
    await pre(c, 'a', config, {}, { ukit_harness: 'omp' });
    const d = disp(c, 'a');
    expect(d).toMatchObject({ host: 'omp', cap: 2, capBound: 'host:omp' });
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
    const rs = await Promise.all(ids.map((id, i) => pre(c, id, null, { files: [`src/f${i}.js`] })));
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
