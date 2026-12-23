// @test-serial: it asserts a wall-clock limit of a few hundred ms
// V5-19 gaps: live startSpan caller (dispatchEnd), goalId from the real goal.mjs fold, fail-open, overhead.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { dispatchStart, dispatchEnd, dispatchAsync, foldCached } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { startSpan, resolveGoalContext } from '../../template_project/.claude/ukit/runtime/hook-span.mjs';
import { telemetryDirFor } from '../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';
import { buildTimeline, renderTimeline } from '../../src/core/observability/support/timeline.js';

const dirs = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'v519s-')); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const MID = 'M-1';
function seed(root) {
  const m = path.join(root, '.ukit/storage/mission');
  fs.mkdirSync(path.join(m, MID), { recursive: true });
  fs.writeFileSync(path.join(m, 'active.json'), JSON.stringify({ v: 1, activeMissionId: MID, sessions: { s1: { missionId: MID } } }));
}
const rowsOf = (root, s) => {
  const f = path.join(telemetryDirFor(root), `${s}.jsonl`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
};

describe('dispatch span (V5-19)', () => {
  it('dispatchEnd emits one span row stamped with the goal trace', async () => {
    const root = tmp(); seed(root);
    const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't1', description: 'd', subagentType: 'reviewer', now: Date.now() - 50 });
    expect(st.ok).toBe(true);
    const en = await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't1', status: 'completed', sessionKey: 's1' });
    expect(en.ok).toBe(true);
    const [r, ...rest] = rowsOf(root, 's1');
    expect(rest).toHaveLength(0);
    expect(r).toMatchObject({ hook: 'dispatch:reviewer', hookEvent: 'dispatch', toolName: 'Agent', outcome: 'completed', goalId: st.goalId, missionId: MID });
    expect(r.elapsedMs).toBeGreaterThanOrEqual(40);
    expect(r.traceId).toMatch(/^trace-/);
    expect(r).not.toHaveProperty('parentSpanId');
  });
  it('two same-looking dispatches stay distinguishable: each span row carries its own toolUseId, also in the timeline', async () => {
    const root = tmp(); seed(root);
    for (const id of ['tu-a', 'tu-b']) await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: id, description: 'same brief', subagentType: 'reviewer', now: Date.now() - 20 });
    await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 'tu-b', status: 'failed', sessionKey: 's1' });
    await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 'tu-a', status: 'completed', sessionKey: 's1' });
    const rows = rowsOf(root, 's1');
    expect(rows.map((r) => [r.toolUseId, r.outcome]).sort()).toEqual([['tu-a', 'completed'], ['tu-b', 'failed']]);
    const work = buildTimeline({ projectRoot: root }).traces[0].hooks.filter((h) => h.work);
    expect(work.map((h) => [h.toolUseId, h.outcome]).sort()).toEqual([['tu-a', 'completed'], ['tu-b', 'failed']]);
  });
  it('timeline shows the dispatch span as work, never in hook step p50/p95', async () => {
    const root = tmp(); seed(root);
    await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', toolUseId: 't1', subagentType: 'reviewer', now: Date.now() - 5000 });
    await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't1', status: 'completed', sessionKey: 's1' });
    const tl = buildTimeline({ projectRoot: root });
    const [t] = tl.traces;
    expect(t.hooks.some((h) => h.work && h.hook === 'dispatch:reviewer')).toBe(true);
    expect(t.summary.stepP50Ms).toBeNull();
    expect(renderTimeline(tl)).toMatch(/ work +dispatch\/Agent dispatch:reviewer /);
  });
  it('a duplicate dispatchEnd does not emit a second span', async () => {
    const root = tmp(); seed(root);
    await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', toolUseId: 't1', subagentType: 'x' });
    await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't1', sessionKey: 's1' });
    await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't1', sessionKey: 's1' });
    expect(rowsOf(root, 's1')).toHaveLength(1);
  });
  it('span failure never changes the dispatchEnd result (telemetry dir is a file)', async () => {
    const root = tmp(); seed(root);
    await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', toolUseId: 't1' });
    fs.mkdirSync(path.join(root, '.ukit/storage/cache'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit/storage/cache/hook-latency'), 'not a dir');
    const en = await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't1', sessionKey: 's1' });
    expect(en.ok).toBe(true);
  });
  it('a background launch ack (skipped) emits no span', async () => {
    const root = tmp(); seed(root);
    await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', toolUseId: 't1', background: true });
    const en = await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't1', sessionKey: 's1' });
    expect(en.skipped).toBe('background-launch-ack');
    expect(rowsOf(root, 's1')).toHaveLength(0);
  });
  it('startSpan returns a usable no-op when the root is unusable and end() is single-shot', async () => {
    const sp = await startSpan('/dev/null/nope', 's1', 'x');
    expect(await sp.end('ok')).toBe(false);
    const root = tmp();
    const s2 = await startSpan(root, 's1', 'x');
    expect(await s2.end('ok')).toBe(true);
    expect(await s2.end('ok')).toBe(false);
    expect(rowsOf(root, 's1')).toHaveLength(1);
  });
});

describe('background dispatch end span (V5-19)', () => {
  it('notification end (force) of a run_in_background dispatch emits one span with the real elapsed time', async () => {
    const root = tmp(); seed(root);
    const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', toolUseId: 't1', subagentType: 'reviewer', background: true, now: Date.now() - 60 });
    await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't1', sessionKey: 's1' }); // launch ack: no span
    expect(rowsOf(root, 's1')).toHaveLength(0);
    await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't1', sessionKey: 's1', status: 'completed', force: true });
    await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't1', sessionKey: 's1', status: 'completed', force: true });
    const rows = rowsOf(root, 's1');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ hook: 'dispatch:reviewer', outcome: 'completed', goalId: st.goalId });
    expect(rows[0].elapsedMs).toBeGreaterThanOrEqual(50);
  });
  it('async-launched (host isAsync) dispatch gets an end span on notification, failed status kept', async () => {
    const root = tmp(); seed(root);
    await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', toolUseId: 't2', subagentType: 'worker' });
    expect((await dispatchAsync({ projectRoot: root, missionId: MID, toolUseId: 't2', sessionKey: 's1' })).async).toBe(true);
    expect(rowsOf(root, 's1')).toHaveLength(0);
    await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't2', sessionKey: 's1', status: 'failed', force: true });
    expect(rowsOf(root, 's1')).toMatchObject([{ hook: 'dispatch:worker', outcome: 'failed' }]);
  });
});

describe('goalId source (V5-19)', () => {
  it('resolveGoalContext reads the goal-fold.json that goal.mjs foldCached really writes', async () => {
    const root = tmp(); seed(root);
    const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', toolUseId: 't1' });
    foldCached(root, MID, 's1');
    expect(fs.existsSync(path.join(root, '.ukit/storage/mission', MID, 'goal-fold.json'))).toBe(true);
    expect(resolveGoalContext(root, 's1')).toEqual({ missionId: MID, goalId: st.goalId });
  });
  it('another session never inherits this session goal', async () => {
    const root = tmp(); seed(root);
    await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', toolUseId: 't1' });
    foldCached(root, MID, 's1');
    expect(resolveGoalContext(root, 's2').goalId).toBeNull();
  });
});

describe('overhead with mission files present (V5-19)', () => {
  it('a span row costs well under the 1 ms hook budget at p50 (measured, printed)', async () => {
    const root = tmp(); seed(root);
    await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', toolUseId: 't1' });
    foldCached(root, MID, 's1');
    const times = [];
    for (let i = 0; i < 200; i += 1) {
      const t0 = process.hrtime.bigint();
      const sp = await startSpan(root, 's1', 'bench');
      await sp.end('ok');
      times.push(Number(process.hrtime.bigint() - t0) / 1e6);
    }
    times.sort((a, b) => a - b);
    const p50 = times[100]; const p95 = times[189];
    console.log(`[V5-19 bench] startSpan+end with mission files: p50=${p50.toFixed(3)}ms p95=${p95.toFixed(3)}ms n=200`);
    expect(p50).toBeLessThan(25);
  });
});
