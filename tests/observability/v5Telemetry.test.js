// V5-19 owner acceptance: pending job, stale receipt, replayed record, no_data, retention,
// partial logging failure, redaction, dedup. Temp dirs only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';

import { buildTimeline, renderTimeline } from '../../src/core/observability/support/timeline.js';
import { sanitizeObserved } from '../../src/core/observability/privacy/sanitizeObserved.js';
import { appendTelemetryRow, buildTimingRow, sweepTelemetryDir, telemetryDirFor } from '../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const RUNNER = path.join(ROOT, 'template_project/.claude/ukit/runtime/hook-chain-runner.mjs');
const dirs = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'v519a-')); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

const writeRows = (root, session, rows) => {
  const d = telemetryDirFor(root); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${session}.jsonl`), rows.map((r) => `${JSON.stringify(r)}\n`).join(''));
};
function seedGoal(root, { jobs = [], dispatches = [] } = {}) {
  const m = path.join(root, '.ukit/storage/mission'); fs.mkdirSync(path.join(m, 'M-1'), { recursive: true });
  fs.writeFileSync(path.join(m, 'active.json'), JSON.stringify({ v: 1, activeMissionId: 'M-1', sessions: { s1: { missionId: 'M-1' } } }));
  fs.writeFileSync(path.join(m, 'M-1/goal-fold.json'), JSON.stringify({
    v: 1, seq: 1, anchorId: 'x', sessions: { s1: { goal: { goalId: 'G-1' }, jobs, dispatches, work: [], workTotal: 0 } },
  }));
}
const row = (o = {}) => ({ v: 1, ts: 1000, hook: 'a.mjs', hookEvent: 'PreToolUse', elapsedMs: 5, outcome: 'ok', traceId: 'trace-t', spanId: 'span-1', goalId: 'G-1', ...o });

describe('V5-19 telemetry scenarios', () => {
  it('a replayed hook record is deduped in the timeline, distinct spans are kept', () => {
    const root = tmp();
    writeRows(root, 's1', [row(), row(), row({ spanId: 'span-2', ts: 1001 })]);
    writeRows(root, 's1-replay', [row()]); // same record replayed through another session file
    const t = buildTimeline({ projectRoot: root });
    expect(t.traces[0].summary.hooks).toBe(2);
  });

  it('an unmeasured metric is no_data, never 0', () => {
    const root = tmp();
    writeRows(root, 's1', [row({ elapsedMs: null, hook: 'hook-chain-runner' })]);
    const t = buildTimeline({ projectRoot: root });
    expect(t.traces[0].summary.totalStepMs).toBeNull();
    expect(t.traces[0].summary.stepP50Ms).toBeNull();
    const text = renderTimeline(t);
    expect(text).toContain('no_data');
    expect(text).not.toMatch(/total=0ms|p50=0ms/);
  });

  it('a goal with a running job shows it pending; an ended job does not', () => {
    const root = tmp();
    writeRows(root, 's1', [row()]);
    seedGoal(root, { jobs: [['t1', { taskId: 't1', status: 'running', ts: Date.now() - 1000 }], ['t2', { taskId: 't2', status: 'completed', ts: 1 }]] });
    const t = buildTimeline({ projectRoot: root });
    expect(t.traces[0].pending).toEqual([{ kind: 'job', id: 't1', status: 'pending', reason: 'waiting for this job to end', runningMin: expect.any(Number) }]);
    expect(renderTimeline(t)).toContain('pending job t1');
  });

  it('a stale running receipt (older than the stale horizon) is not pending but stays visible as stale', () => {
    const root = tmp();
    writeRows(root, 's1', [row()]);
    seedGoal(root, { jobs: [['old', { taskId: 'old', status: 'running', ts: Date.now() - 7 * 3600 * 1000 }]] });
    const t = buildTimeline({ projectRoot: root });
    expect(t.traces[0].pending).toEqual([]);
    expect(t.traces[0].stale).toEqual([{ kind: 'job', id: 'old', status: 'stale', ageMin: 420 }]);
    expect(renderTimeline(t)).toMatch(/stale job old running 420min with no end receipt/);
  });

  it('a secret-like value in span/observed attributes is redacted before it can be written', () => {
    const secret = `sk-${'a1B2c3D4'.repeat(4)}`;
    const res = sanitizeObserved({ semantic_name: 'tool.completed', payload: { operation: 'PreToolUse', note: `token ${secret} here` } });
    expect(res.ok).toBe(true);
    expect(JSON.stringify(res.record)).not.toContain(secret);
    // the hook row builder is an allowlist: unknown attribute keys never reach a row
    expect(JSON.stringify(buildTimingRow({ hook: 'x', traceId: 't', apiKey: secret, tool_input: secret }))).not.toContain(secret);
  });

  it('a trace-file write failure never throws and the hook chain still exits 0', () => {
    const root = tmp();
    const cache = path.join(root, '.ukit/storage/cache'); fs.mkdirSync(cache, { recursive: true });
    fs.writeFileSync(path.join(cache, 'hook-latency'), 'i am a file, not a directory');
    expect(appendTelemetryRow(root, 's1', row())).toBe(false);
    const hooks = path.join(root, '.claude/hooks'); fs.mkdirSync(hooks, { recursive: true });
    const s1 = path.join(hooks, 'a.mjs');
    fs.writeFileSync(s1, 'export async function runHook(){ return {code:0,stdout:"",stderr:""}; }\n');
    const r = spawnSync(process.execPath, [RUNNER, JSON.stringify({ session_id: 's1', hook_event_name: 'PreToolUse', tool_name: 'Bash' }), s1], {
      encoding: 'utf8', timeout: 30000, cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    });
    expect(r.status).toBe(0);
    expect(r.stderr).not.toMatch(/ENOTDIR|EEXIST|Error/);
  });

  it('per-session file stays within the byte cap (rotation keeps the newest rows)', () => {
    const root = tmp();
    for (let i = 0; i < 80; i += 1) appendTelemetryRow(root, 's1', row({ ts: 2000 + i, spanId: `span-${i}` }), { maxBytes: 4096 });
    const file = path.join(telemetryDirFor(root), 's1.jsonl');
    expect(fs.statSync(file).size).toBeLessThanOrEqual(4096);
    const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(rows.at(-1).spanId).toBe('span-79');
    expect(rows.length).toBeLessThan(80);
  });

  it('the latency directory file count is bounded by the sweep (oldest removed first)', () => {
    const root = tmp();
    const d = telemetryDirFor(root); fs.mkdirSync(d, { recursive: true });
    for (let i = 0; i < 12; i += 1) {
      const f = path.join(d, `s${i}.jsonl`); fs.writeFileSync(f, '{}\n');
      const t = new Date(Date.now() - (100 - i) * 1000); fs.utimesSync(f, t, t);
    }
    const res = sweepTelemetryDir(d, { maxFiles: 8, maxRemovals: 64 });
    expect(res.removed).toBe(4);
    const left = fs.readdirSync(d).sort();
    expect(left).toHaveLength(8);
    expect(left).not.toContain('s0.jsonl');
    expect(left).toContain('s11.jsonl');
  });
});
