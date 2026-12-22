// V5-19: in-flight dispatch listed as pending work; sol:advise span is fail-open work.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { dispatchStart, foldCached } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { startSpan } from '../../template_project/.claude/ukit/runtime/hook-span.mjs';
import { runReview } from '../../template_project/.claude/ukit/runtime/sol-review.mjs';
import { runAdvise } from '../../template_project/.claude/ukit/runtime/sol-advisor.mjs';
import { telemetryDirFor } from '../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';
import { buildTimeline, renderTimeline } from '../../src/core/observability/support/timeline.js';

const dirs = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'v519sol-')); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const MID = 'M-1';
function seed(root) {
  const m = path.join(root, '.ukit/storage/mission');
  fs.mkdirSync(path.join(m, MID), { recursive: true });
  fs.writeFileSync(path.join(m, 'active.json'), JSON.stringify({ v: 1, activeMissionId: MID, sessions: { s1: { missionId: MID } } }));
}
const rowsOf = (root, s) => fs.readFileSync(path.join(telemetryDirFor(root), `${s}.jsonl`), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

describe('in-flight dispatch + sol span (V5-19)', () => {
  it('a running dispatch shows as pending work with its subagent type, then disappears when ended', async () => {
    const root = tmp(); seed(root);
    const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', toolUseId: 't1', subagentType: 'reviewer' });
    foldCached(root, MID, 's1');
    const sp = await startSpan(root, 's1', 'probe'); await sp.end('ok'); // any row creates the goal trace
    const tl = buildTimeline({ projectRoot: root, goal: st.goalId });
    expect(tl.traces[0].pending).toEqual([{ kind: 'dispatch', id: 't1', status: 'pending', reason: 'waiting for this dispatch to end', runningMin: expect.any(Number), label: 'reviewer' }]);
    expect(renderTimeline(tl)).toContain('pending dispatch t1 (reviewer)');
  });
  it('runAdvise writes a sol:advise work row and returns the unchanged result', async () => {
    const root = tmp();
    const res = await runAdvise({ projectRoot: root, sessionId: 's1', stage: 'implementation' });
    expect(res.status).toBe('usage');
    const [r] = rowsOf(root, 's1');
    expect(r).toMatchObject({ hook: 'sol:advise', hookEvent: 'sol', outcome: 'usage' });
    const [t] = buildTimeline({ projectRoot: root }).traces;
    expect(t.hooks[0].work).toBe(true);
    expect(t.summary.stepP50Ms).toBeNull();
  });
  it('runAdvise result is unchanged when telemetry is broken', async () => {
    const root = tmp();
    fs.mkdirSync(path.join(root, '.ukit/storage/cache'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit/storage/cache/hook-latency'), 'x');
    const res = await runAdvise({ projectRoot: root, sessionId: 's1', stage: 'implementation' });
    expect(res.status).toBe('usage');
  });
  it('runReview writes a sol:plan work row and returns the unchanged result', async () => {
    const root = tmp();
    const res = await runReview({ projectRoot: root, sessionId: 's1', phase: 'plan', planText: 'p' });
    expect(res.status).toBe('failed');
    expect(rowsOf(root, 's1')[0]).toMatchObject({ hook: 'sol:plan', hookEvent: 'sol', outcome: 'failed' });
  });
  it('runReview with a bad phase is spanned as sol:review; broken telemetry keeps the result', async () => {
    const root = tmp();
    fs.mkdirSync(path.join(root, '.ukit/storage/cache'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit/storage/cache/hook-latency'), 'x');
    const res = await runReview({ projectRoot: root, sessionId: 's1', phase: 'nope' });
    expect(res.status).toBe('failed');
    const root2 = tmp();
    await runReview({ projectRoot: root2, sessionId: 's1', phase: 'nope' });
    expect(rowsOf(root2, 's1')[0].hook).toBe('sol:review');
  });
});
