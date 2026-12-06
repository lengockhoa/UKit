import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHookTrace, resolveGoalContext, traceIdFor } from '../../../template_project/.claude/ukit/runtime/hook-span.mjs';
import { buildTimingRow } from '../../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';
import { adaptHookTelemetryEvent } from '../../../src/core/observability/adapters/hookTelemetryAdapter.js';
import { buildTimeline, renderTimeline } from '../../../src/core/observability/support/timeline.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const RUNNER = path.join(ROOT, 'template_project/.claude/ukit/runtime/hook-chain-runner.mjs');
const dirs = [];
function tmp() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'v519-')); dirs.push(d); return d; }
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

function seedMission(root, { goalFold = true } = {}) {
  const m = path.join(root, '.ukit/storage/mission');
  fs.mkdirSync(path.join(m, 'M-1'), { recursive: true });
  fs.writeFileSync(path.join(m, 'active.json'), JSON.stringify({ v: 1, activeMissionId: 'M-1', sessions: { s1: { missionId: 'M-1' } } }));
  if (goalFold) fs.writeFileSync(path.join(m, 'M-1/goal-fold.json'), JSON.stringify({ goalId: 'G-7' }));
}

describe('hook-span', () => {
  it('picks up mission + goal from pointer and goal-fold.json', () => {
    const root = tmp(); seedMission(root);
    expect(resolveGoalContext(root, 's1')).toEqual({ missionId: 'M-1', goalId: 'G-7' });
  });
  it('goalId from the real per-session goal-fold.json flows into the trace, per session', async () => {
    const root = tmp(); seedMission(root, { goalFold: false });
    const { appendEvent } = await import('../../../template_project/.claude/ukit/runtime/mission/store.mjs');
    const { goalStatus } = await import('../../../template_project/.claude/ukit/runtime/mission/goal.mjs');
    await appendEvent(root, 'M-1', { kind: 'goal.activate', dedupeKey: 'a', sessionKey: 's1', data: { goalId: 'G-real' } });
    await appendEvent(root, 'M-1', { kind: 'goal.activate', dedupeKey: 'b', sessionKey: 's2', data: { goalId: 'G-other' } });
    goalStatus(root, 'M-1', 's1'); // writes goal-fold.json
    expect(resolveGoalContext(root, 's1')).toEqual({ missionId: 'M-1', goalId: 'G-real' });
    expect(resolveGoalContext(root, 's2').goalId).toBe('G-other');
    expect(resolveGoalContext(root, 's3').goalId).toBeNull();
    expect(createHookTrace(root, 's1').chain.goalId).toBe('G-real');
  });
  it('degrades to mission only without goal-fold, and to nulls without pointer', () => {
    const a = tmp(); seedMission(a, { goalFold: false });
    expect(resolveGoalContext(a, 's1')).toEqual({ missionId: 'M-1', goalId: null });
    expect(resolveGoalContext(tmp(), 's1')).toEqual({ missionId: null, goalId: null });
  });
  it('trace id is stable per session+goal and differs across goals', () => {
    const t = (g) => traceIdFor({ sessionId: 's1', goalId: g });
    expect(t('G-1')).toBe(t('G-1'));
    expect(t('G-1')).not.toBe(t('G-2'));
  });
  it('steps share the trace, parent the chain span, and get unique span ids', () => {
    const root = tmp(); seedMission(root);
    const tr = createHookTrace(root, 's1');
    const a = tr.step(); const b = tr.step();
    expect(a.traceId).toBe(tr.traceId);
    expect(a.parentSpanId).toBe(tr.chain.spanId);
    expect(a.spanId).not.toBe(b.spanId);
    expect(a.goalId).toBe('G-7');
  });
});

describe('row + adapter', () => {
  it('buildTimingRow carries span fields only when supplied', () => {
    expect(buildTimingRow({ hook: 'x' })).not.toHaveProperty('traceId');
    expect(buildTimingRow({ hook: 'x', traceId: 'trace-a', spanId: 'span-b', goalId: 'G' })).toMatchObject({ traceId: 'trace-a', spanId: 'span-b', goalId: 'G' });
  });
  it('adapter maps traceId/spanId to record trace_id/span_id (no longer untraced)', () => {
    const rec = adaptHookTelemetryEvent({ v: 1, ts: Date.now(), hook: 'h.sh', hookEvent: 'PreToolUse', elapsedMs: 3, outcome: 'ok', traceId: 'trace-a', spanId: 'span-b', parentSpanId: 'span-c', goalId: 'G-7' });
    expect(rec).not.toBeNull();
    expect(rec.trace_id).toBe('trace-a');
    expect(rec.span_id).toBe('span-b');
  });
  it('adapter still accepts legacy rows without trace ids', () => {
    const rec = adaptHookTelemetryEvent({ v: 1, ts: Date.now(), hook: 'h.sh', elapsedMs: 3, outcome: 'ok' });
    expect(rec).not.toBeNull();
    expect(rec.trace_id ?? null).toBeNull();
  });
});

describe('runner integration + timeline', () => {
  it('runner stamps step and chain rows with the goal trace; timeline groups by trace', () => {
    const root = tmp(); seedMission(root);
    const hooks = path.join(root, '.claude/hooks'); fs.mkdirSync(hooks, { recursive: true });
    const s1 = path.join(hooks, 'a.mjs'); const s2 = path.join(hooks, 'b.sh');
    fs.writeFileSync(s1, 'export async function runHook(){ return {code:0,stdout:"",stderr:""}; }\n');
    fs.writeFileSync(s2, '#!/bin/bash\nexit 0\n', { mode: 0o755 });
    const r = spawnSync(process.execPath, [RUNNER, JSON.stringify({ session_id: 's1', hook_event_name: 'PreToolUse', tool_name: 'Bash' }), s1, s2], {
      encoding: 'utf8', timeout: 30000,
    });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    const file = path.join(root, '.ukit/storage/cache/hook-latency/s1.jsonl');
    const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(new Set(rows.map((x) => x.traceId)).size).toBe(1);
    expect(rows.every((x) => x.goalId === 'G-7')).toBe(true);
    const steps = rows.filter((x) => x.hook !== 'hook-chain-runner');
    expect(steps.every((x) => x.parentSpanId)).toBe(true);

    const tl = buildTimeline({ projectRoot: root });
    expect(tl.traces).toHaveLength(1);
    expect(tl.traces[0].goalId).toBe('G-7');
    expect(tl.traces[0].summary.hooks).toBe(rows.length);
    expect(renderTimeline(tl)).toContain('a.mjs');
  });
  it('timeline: legacy rows group as untraced, filters work, empty is honest', () => {
    const root = tmp();
    const d = path.join(root, '.ukit/storage/cache/hook-latency'); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'old.jsonl'), `${JSON.stringify({ v: 1, ts: 1, hook: 'x.sh', elapsedMs: 4, outcome: 'timeout' })}\nnot json\n`);
    fs.writeFileSync(path.join(d, 'new.jsonl'), `${JSON.stringify({ v: 1, ts: 2, hook: 'y.sh', elapsedMs: 2, outcome: 'ok', traceId: 'trace-z', goalId: 'G' })}\n`);
    const all = buildTimeline({ projectRoot: root });
    expect(all.traces.map((t) => t.traceId).sort()).toEqual(['trace-z', 'untraced:old']);
    expect(all.traces.find((t) => t.traceId === 'untraced:old').summary.outcomes).toEqual({ timeout: 1 });
    expect(buildTimeline({ projectRoot: root, trace: 'trace-z' }).traces).toHaveLength(1);
    expect(buildTimeline({ projectRoot: root, goal: 'nope' }).traces).toHaveLength(0);
    expect(renderTimeline(buildTimeline({ projectRoot: tmp() }))).toMatch(/no hook latency rows/);
  });
});
