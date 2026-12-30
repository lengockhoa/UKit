import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { summarizeDelays, summarizeMissionDelays, recordDelayStart, recordDelayEnd, recordFailure, recordCause } from '../../template_project/.claude/ukit/runtime/mission/delay.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const ev = (seq, kind, id, ts, extra = {}) => ({ seq, kind, ts, data: { id, ...extra } });

describe('summarizeDelays (synthetic)', () => {
  it('totals delay by reason and diagnosis time', () => {
    const r = summarizeDelays([
      ev(1, 'delay.start', 'q1', 1000, { reason: 'quota' }), ev(2, 'delay.end', 'q1', 4000),
      ev(3, 'delay.start', 'a1', 5000, { reason: 'approval' }), ev(4, 'delay.end', 'a1', 6500),
      ev(5, 'delay.start', 'q2', 7000, { reason: 'quota' }), ev(6, 'delay.end', 'q2', 8000),
      ev(7, 'diagnosis.failure', 'd1', 10000), ev(8, 'diagnosis.cause', 'd1', 25000),
    ]);
    expect(r.delayMs.byReason).toEqual({ quota: 4000, approval: 1500 });
    expect(r.delayMs.total).toBe(5500);
    expect(r.diagnosis.totalMs).toBe(15000);
  });
  it('reports UNKNOWN when nothing or only half is recorded', () => {
    const empty = summarizeDelays([]);
    expect(empty.delayMs.total).toBe('UNKNOWN');
    expect(empty.diagnosis.totalMs).toBe('UNKNOWN');
    const half = summarizeDelays([ev(1, 'delay.start', 'q', 1, { reason: 'quota' }), ev(2, 'diagnosis.failure', 'd', 2)]);
    expect(half.delayMs.byReason.quota).toBe('UNKNOWN');
    expect(half.openIntervals).toBe(1);
    expect(half.diagnosis.unresolved).toBe(1);
  });
  it('an id used again after its end (one approval id per session) counts every interval', () => {
    const id = 'auto-approval:s1';
    const r = summarizeDelays([
      ev(1, 'delay.start', id, 1000, { reason: 'approval' }), ev(2, 'delay.end', id, 2000),
      ev(3, 'delay.start', id, 5000, { reason: 'approval' }), ev(4, 'delay.start', id, 5500, { reason: 'approval' }),
      ev(5, 'delay.end', id, 8000), ev(6, 'delay.end', id, 9000),
      ev(7, 'delay.start', id, 10000, { reason: 'approval' }),
    ]);
    expect(r.intervals.map((i) => i.ms)).toEqual([1000, 3000, null]);
    expect(r.delayMs.byReason).toEqual({ approval: 4000 });
    expect(r.counts).toEqual({ approval: 3 });
    expect(r.openIntervals).toBe(1);
  });
});

describe('journal round trip + CLI', () => {
  it('records and summarizes from the mission journal', async () => {
    const c = await setup();
    await recordDelayStart({ ...c, id: 'w1', reason: 'approval' });
    await recordDelayEnd({ ...c, id: 'w1' });
    await recordFailure({ ...c, id: 'd1', text: 'tests red' });
    await recordCause({ ...c, id: 'd1', text: 'stale cache' });
    const r = summarizeMissionDelays(c.projectRoot, c.missionId);
    expect(r.intervals).toHaveLength(1);
    expect(typeof r.delayMs.total).toBe('number');
    expect(typeof r.diagnosis.totalMs).toBe('number');
  });
  it('CLI delay start/end/report', async () => {
    const c = await setup();
    const lines = []; const run = (...argv) => runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey });
    await run('capture', 'hello');
    await run('delay', 'start', 'w1', 'quota', 'rate limited');
    await run('delay', 'end', 'w1');
    await run('delay', 'report');
    expect(lines.join('\n')).toContain('"quota"');
  });
});
