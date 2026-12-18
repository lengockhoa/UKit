// V5-19 wave-6 (agent 5): distinct causes, project separation and cold re-reading of the diagnostic timeline.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildTimeline, renderTimeline } from '../../src/core/observability/support/timeline.js';
import { appendTelemetryRow, buildTimingRow, telemetryDirFor } from '../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const dirs = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w65tl-')); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const writeRows = (root, session, rows) => {
  const d = telemetryDirFor(root); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${session}.jsonl`), rows.map((r) => `${JSON.stringify(r)}\n`).join(''));
};
const row = (o = {}) => ({ v: 1, ts: 1000, hook: 'a.mjs', hookEvent: 'PreToolUse', elapsedMs: 5, outcome: 'ok', traceId: 'trace-1', spanId: 'span-1', goalId: 'G-1', ...o });

describe('V5-19 distinct diagnostic causes', () => {
  // V5-19 #130
  it('an unmeasured step stays no_data and is not a failure, while a timed out step keeps its exact cause', () => {
    const root = tmp();
    writeRows(root, 's1', [
      row({ spanId: 'a', ts: 1, hook: 'unmeasured.mjs', elapsedMs: null }),
      row({ spanId: 'b', ts: 2, hook: 'slow.mjs', elapsedMs: 9000, outcome: 'timeout' }),
      row({ spanId: 'c', ts: 3, hook: 'ok.mjs', elapsedMs: 4 }),
    ]);
    const t = buildTimeline({ projectRoot: root }).traces[0];
    expect(t.summary.failures).toBe(1);
    expect(t.summary.outcomes).toEqual({ timeout: 1 });
    const byHook = Object.fromEntries(t.hooks.map((h) => [h.hook, h]));
    expect(byHook['unmeasured.mjs']).toMatchObject({ elapsedMs: null, outcome: 'ok' });
    expect(byHook['slow.mjs']).toMatchObject({ elapsedMs: 9000, outcome: 'timeout' });
    const text = renderTimeline({ traces: [t], tracesTotal: 1 });
    expect(text).toMatch(/unmeasured\.mjs \?ms ok/);
    expect(text).toMatch(/slow\.mjs 9000ms timeout/);
  });
});

describe('V5-19 project separation', () => {
  // V5-19 #145
  it('two projects keep separate telemetry directories and never see each other traces', () => {
    const a = tmp(); const b = tmp();
    expect(telemetryDirFor(a)).not.toBe(telemetryDirFor(b));
    expect(appendTelemetryRow(a, 'sess', buildTimingRow({ hook: 'only-a.mjs', traceId: 'trace-A', elapsedMs: 3 }))).toBe(true);
    expect(appendTelemetryRow(b, 'sess', buildTimingRow({ hook: 'only-b.mjs', traceId: 'trace-B', elapsedMs: 4 }))).toBe(true);
    const ta = buildTimeline({ projectRoot: a }); const tb = buildTimeline({ projectRoot: b });
    expect(ta.traces.map((t) => t.traceId)).toEqual(['trace-A']);
    expect(tb.traces.map((t) => t.traceId)).toEqual(['trace-B']);
    expect(JSON.stringify(ta)).not.toContain('only-b.mjs');
    expect(JSON.stringify(tb)).not.toContain('only-a.mjs');
  });

  // V5-19 #145
  it('a hostile session id cannot write outside the project telemetry directory', () => {
    const root = tmp();
    expect(appendTelemetryRow(root, '../../escape', buildTimingRow({ hook: 'x.mjs', traceId: 't', elapsedMs: 1 }))).toBe(true);
    const dir = telemetryDirFor(root);
    const written = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl'));
    expect(written).toHaveLength(1);
    expect(written[0]).not.toContain('/');
    expect(fs.existsSync(path.join(root, '.ukit', 'escape.jsonl'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'escape.jsonl'))).toBe(false);
  });
});

describe('V5-19 evidence continues from current state', () => {
  // V5-19 #115 #237
  it('a fresh process reconstructs the same timeline from disk as the in-process reader', () => {
    const root = tmp();
    writeRows(root, 's1', [row(), row({ spanId: 'span-2', ts: 1001, hook: 'b.mjs', outcome: 'error' })]);
    const inProc = buildTimeline({ projectRoot: root });
    const run = () => spawnSync(process.execPath, [path.join(ROOT, 'bin/ukit'), 'telemetry', 'timeline', '--json'], { cwd: root, encoding: 'utf8', timeout: 30000, env: { ...process.env, UKIT_TELEMETRY: '0' } });
    const first = run(); const second = run();
    expect(first.status, first.stderr).toBe(0);
    expect(second.stdout).toBe(first.stdout);
    const parsed = JSON.parse(first.stdout);
    const traces = parsed.traces ?? parsed.timeline?.traces;
    expect(traces[0].traceId).toBe(inProc.traces[0].traceId);
    expect(traces[0].summary).toEqual(inProc.traces[0].summary);
    expect(traces[0].summary.outcomes).toEqual({ error: 1 });
  });
});

describe('V5-19 a completed dispatch is not counted as a failure', () => {
  it('completed is a success terminal; failed and killed dispatches stay failures with their exact outcome', () => {
    const root = tmp();
    writeRows(root, 's1', [
      row({ spanId: 'a', ts: 1, hook: 'dispatch:code-reviewer', hookEvent: 'dispatch', elapsedMs: 40, outcome: 'completed' }),
      row({ spanId: 'b', ts: 2, hook: 'dispatch:builder', hookEvent: 'dispatch', elapsedMs: 50, outcome: 'failed' }),
      row({ spanId: 'c', ts: 3, hook: 'dispatch:scout', hookEvent: 'dispatch', elapsedMs: 60, outcome: 'killed' }),
    ]);
    const t = buildTimeline({ projectRoot: root }).traces[0];
    expect(t.summary.failures).toBe(2);
    expect(t.summary.outcomes).toEqual({ failed: 1, killed: 1 });
  });

  it('a successful Sol advise/review span (status done) is not a failure; an error span still is', () => {
    const root = tmp();
    writeRows(root, 's1', [
      row({ spanId: 'a', ts: 1, hook: 'sol:advise', hookEvent: 'sol', elapsedMs: 40, outcome: 'done' }),
      row({ spanId: 'b', ts: 2, hook: 'sol:review', hookEvent: 'sol', elapsedMs: 50, outcome: 'error' }),
    ]);
    const t = buildTimeline({ projectRoot: root }).traces[0];
    expect(t.summary.failures).toBe(1);
    expect(t.summary.outcomes).toEqual({ error: 1 });
  });
});
