// V5-19 closure: lifecycle correlation, honest unavailable values, redaction and bounded retention.
// Temp dirs only; no network. Requirement ids are named above each case.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { buildTimeline, renderTimeline } from '../../src/core/observability/support/timeline.js';
import { sanitizeObserved } from '../../src/core/observability/privacy/sanitizeObserved.js';
import { appendTelemetryRow, buildTimingRow, sweepTelemetryDir, telemetryDirFor } from '../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';

const dirs = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'v519b-')); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

const writeRows = (root, session, rows) => {
  const d = telemetryDirFor(root); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${session}.jsonl`), rows.map((r) => `${JSON.stringify(r)}\n`).join(''));
};
const row = (o = {}) => ({ v: 1, ts: 1000, hook: 'a.mjs', hookEvent: 'PreToolUse', elapsedMs: 5, outcome: 'ok', traceId: 'trace-1', spanId: 'span-1', goalId: 'G-1', missionId: 'M-1', ...o });
function seedGoal(root, sessions) {
  const m = path.join(root, '.ukit/storage/mission'); fs.mkdirSync(path.join(m, 'M-1'), { recursive: true });
  fs.writeFileSync(path.join(m, 'active.json'), JSON.stringify({ v: 1, activeMissionId: 'M-1', sessions: {} }));
  fs.writeFileSync(path.join(m, 'M-1/goal-fold.json'), JSON.stringify({ v: 1, seq: 1, anchorId: 'x', sessions }));
}

describe('V5-19 correlation', () => {
  // V5-19 #62 #92 one task is traceable by trace, goal and mission; another trace is never mixed in
  it('rows carry goal and mission ids and a trace filter returns only that task', () => {
    const root = tmp();
    writeRows(root, 's1', [row(), row({ spanId: 'span-2', ts: 1001 }), row({ traceId: 'trace-2', goalId: 'G-2', missionId: 'M-2', spanId: 'span-9', ts: 1002 })]);
    const t = buildTimeline({ projectRoot: root, trace: 'trace-1' });
    expect(t.tracesTotal).toBe(1);
    expect(t.traces[0]).toMatchObject({ traceId: 'trace-1', goalId: 'G-1', missionId: 'M-1' });
    expect(t.traces[0].hooks.map((h) => h.spanId)).toEqual(['span-1', 'span-2']);
    const byGoal = buildTimeline({ projectRoot: root, goal: 'G-2' });
    expect(byGoal.traces.map((x) => x.traceId)).toEqual(['trace-2']);
    expect(renderTimeline(t)).toContain('goal=G-1 mission=M-1');
  });

  // V5-19 #63 #124 #67 a running dispatch and job of this goal show as pending with the dispatch label; another goal job is excluded
  it('pending dispatch and job of this goal are listed with their labels and other goals are excluded', () => {
    const root = tmp();
    writeRows(root, 's1', [row()]);
    seedGoal(root, {
      s1: { goal: { goalId: 'G-1' }, jobs: [['j1', { taskId: 'j1', status: 'running', ts: Date.now() - 1000 }]],
        dispatches: [['d1', { status: 'running', ts: Date.now() - 1000, subagentType: 'code-reviewer' }]] },
      s2: { goal: { goalId: 'G-OTHER' }, jobs: [['jx', { taskId: 'jx', status: 'running', ts: Date.now() - 1000 }]], dispatches: [] },
    });
    const t = buildTimeline({ projectRoot: root });
    expect(t.traces[0].pending).toEqual([
      { kind: 'job', id: 'j1', status: 'pending', reason: 'waiting for this job to end', runningMin: expect.any(Number) },
      { kind: 'dispatch', id: 'd1', status: 'pending', reason: 'waiting for this dispatch to end', runningMin: expect.any(Number), label: 'code-reviewer' },
    ]);
    expect(renderTimeline(t)).toContain('pending dispatch d1 (code-reviewer)');
    expect(JSON.stringify(t)).not.toContain('jx');
  });

  // V5-19 #124 #198 waiting, failure, and stale are different states in one digest
  it('a failed hook, a pending job and a stale job are reported as three different states', () => {
    const root = tmp();
    writeRows(root, 's1', [row(), row({ spanId: 'span-2', ts: 1001, outcome: 'timeout' })]);
    seedGoal(root, { s1: { goal: { goalId: 'G-1' }, jobs: [
      ['live', { taskId: 'live', status: 'running', ts: Date.now() - 1000 }],
      ['old', { taskId: 'old', status: 'running', ts: Date.now() - 8 * 3600 * 1000 }],
      ['done', { taskId: 'done', status: 'completed', ts: 1 }],
    ], dispatches: [] } });
    const t = buildTimeline({ projectRoot: root }).traces[0];
    expect(t.summary).toMatchObject({ failures: 1, outcomes: { timeout: 1 } });
    expect(t.pending.map((p) => p.id)).toEqual(['live']);
    expect(t.stale.map((p) => p.id)).toEqual(['old']);
    const text = renderTimeline({ traces: [t], tracesTotal: 1 });
    expect(text).toMatch(/pending job live/);
    expect(text).toMatch(/stale job old running \d+min with no end receipt/);
    expect(text).not.toContain('done');
  });

  // V5-19 #106 identical repeated rows are shown once; a row with a new span is real progress and is kept
  it('byte-identical repeated rows collapse while a new span still counts as progress', () => {
    const root = tmp();
    writeRows(root, 's1', [row({ outcome: 'timeout' }), row({ outcome: 'timeout' }), row({ outcome: 'timeout' })]);
    expect(buildTimeline({ projectRoot: root }).traces[0].summary).toMatchObject({ hooks: 1, failures: 1 });
    writeRows(root, 's1', [row({ outcome: 'timeout' }), row({ outcome: 'timeout' }), row({ outcome: 'ok', spanId: 'span-2', ts: 2000 })]);
    expect(buildTimeline({ projectRoot: root }).traces[0].summary).toMatchObject({ hooks: 2, failures: 1 });
  });

  // V5-19 #104 #184 a late row from an older trace stays attributed to its own trace and goal
  it('a late row for an older trace is attributed to that trace, not the newest one', () => {
    const root = tmp();
    writeRows(root, 's1', [row({ ts: 5000, traceId: 'trace-new', goalId: 'G-new', spanId: 'n1' })]);
    writeRows(root, 's2', [row({ ts: 100, traceId: 'trace-old', goalId: 'G-old', spanId: 'o1', outcome: 'late-end' })]);
    const t = buildTimeline({ projectRoot: root });
    expect(t.traces.map((x) => [x.traceId, x.goalId])).toEqual([['trace-new', 'G-new'], ['trace-old', 'G-old']]);
    expect(t.traces[1].summary.outcomes).toEqual({ 'late-end': 1 });
  });
});

describe('V5-19 honest unavailable values', () => {
  // V5-19 #127 #123 an unmeasured elapsed value is never turned into zero, a measured zero stays zero
  it('unknown elapsed stays null in the row and renders as a question mark, measured zero stays zero', () => {
    expect(buildTimingRow({ hook: 'x', elapsedMs: undefined }).elapsedMs).toBeNull();
    expect(buildTimingRow({ hook: 'x', elapsedMs: 'fast' }).elapsedMs).toBeNull();
    expect(buildTimingRow({ hook: 'x', elapsedMs: 0 }).elapsedMs).toBe(0);
    const root = tmp();
    writeRows(root, 's1', [row({ elapsedMs: null }), row({ elapsedMs: 0, spanId: 'span-2', ts: 1001 })]);
    const t = buildTimeline({ projectRoot: root }).traces[0];
    expect(t.hooks.map((h) => h.elapsedMs)).toEqual([null, 0]);
    expect(renderTimeline({ traces: [t], tracesTotal: 1 })).toMatch(/a\.mjs \?ms ok[\s\S]*a\.mjs 0ms ok/);
    expect(t.summary.totalStepMs).toBe(0); // one measured zero is a measurement, unlike no data
  });

  // V5-19 #125 the stage split is optional: absent when unmeasured, present when measured
  it('the stage split appears in the row only when it was measured', () => {
    expect('stageMs' in buildTimingRow({ hook: 'x', elapsedMs: 3 })).toBe(false);
    expect(buildTimingRow({ hook: 'x', elapsedMs: 9, stageMs: 4 }).stageMs).toBe(4);
  });

  // V5-19 #126 a diagnosed stale state names its reason and the object to check
  it('a stale receipt line carries the reason, the object id and the safe next step', () => {
    const root = tmp();
    writeRows(root, 's1', [row()]);
    seedGoal(root, { s1: { goal: { goalId: 'G-1' }, jobs: [['job-77', { taskId: 'job-77', status: 'running', ts: Date.now() - 9 * 3600 * 1000 }]], dispatches: [] } });
    const line = renderTimeline(buildTimeline({ projectRoot: root })).split('\n').find((l) => l.includes('stale'));
    expect(line).toContain('job job-77');
    expect(line).toContain('no end receipt');
    expect(line).toContain('check the host task before any retry');
  });

  // V5-19 #166 an empty store reports that explicitly instead of an empty success
  it('with no rows the timeline says so', () => {
    expect(renderTimeline(buildTimeline({ projectRoot: tmp() }))).toBe('timeline: no hook latency rows found');
  });
});

describe('V5-19 redaction and bounded storage', () => {
  const secret = `sk-${'Zy9xWv8U'.repeat(4)}`;

  // V5-19 #143 #144 #153 deny-listed content keys are dropped regardless of case and secrets in kept values are redacted
  it('prompt, command and output keys are dropped case-insensitively and secrets in kept values are redacted', () => {
    const res = sanitizeObserved({ semantic_name: 'tool.completed', payload: {
      operation: 'PreToolUse', Prompt: 'user typed private text', COMMAND: 'curl -H key', stdout: 'file contents here',
      note: `bearer ${secret}`, tool_name: 'Bash',
    } });
    expect(res.ok).toBe(true);
    const out = JSON.stringify(res.record);
    expect(out).not.toContain('private text');
    expect(out).not.toContain('curl -H');
    expect(out).not.toContain('file contents here');
    expect(out).not.toContain(secret);
    expect(res.record.payload.tool_name).toBe('Bash');
    expect(res.record.redaction_version).toMatch(/^df-redact-/);
  });

  // V5-19 #142 only allowlisted envelope fields reach a stored event
  it('unknown envelope fields never reach a stored event', () => {
    const res = sanitizeObserved({ semantic_name: 'tool.completed', apiKey: secret, home_dir: '/Users' + '/x', payload: { operation: 'x' } });
    expect(res.ok).toBe(true);
    expect(Object.keys(res.record)).not.toContain('apiKey');
    expect(Object.keys(res.record)).not.toContain('home_dir');
    expect(JSON.stringify(res.record)).not.toContain(secret);
  });

  // V5-19 #144 routine rows use scoped ids and metadata, not content: tool input and bodies cannot be written
  it('a hook row built from a payload with bodies keeps only scoped metadata', () => {
    const r = buildTimingRow({ hook: 'h.mjs', event: 'PreToolUse', tool: 'Write', traceId: 't', tool_input: { content: 'SECRET FILE BODY' }, stdout: 'out', prompt: 'p', elapsedMs: 2 });
    const allowed = ['v', 'ts', 'hookEvent', 'toolName', 'toolUseId', 'hook', 'elapsedMs', 'outcome', 'stageMs', 'traceId', 'spanId', 'parentSpanId', 'goalId', 'missionId'];
    expect(Object.keys(r).filter((k) => !allowed.includes(k))).toEqual([]);
    expect(JSON.stringify(r)).not.toMatch(/SECRET FILE BODY|"out"|"p"/);
  });

  // V5-19 #224 #163 after rotation and a fresh read the file holds no content fields, stays under its cap and keeps the newest row
  it('after rotation the stored file contains no secret, honors the cap and keeps the newest row', () => {
    const root = tmp();
    for (let i = 0; i < 60; i += 1) {
      appendTelemetryRow(root, 'sess', buildTimingRow({ hook: 'h.mjs', traceId: 't', spanId: `s${i}`, ts: 3000 + i, elapsedMs: i, tool_input: secret, apiKey: secret }), { maxBytes: 2048 });
    }
    const file = path.join(telemetryDirFor(root), 'sess.jsonl');
    const text = fs.readFileSync(file, 'utf8');
    expect(fs.statSync(file).size).toBeLessThanOrEqual(2048);
    expect(text).not.toContain(secret);
    const rows = text.trim().split('\n').map((l) => JSON.parse(l));
    expect(rows.at(-1).spanId).toBe('s59');
    expect(fs.readdirSync(telemetryDirFor(root)).filter((f) => f.includes('.rot-') || f.endsWith('.lock'))).toEqual([]);
  });

  // V5-19 #163 retention by age: files older than the horizon are removed, fresh ones are kept
  it('the sweep removes files past the age horizon and keeps fresh ones', () => {
    const root = tmp();
    const d = telemetryDirFor(root); fs.mkdirSync(d, { recursive: true });
    const now = Date.now();
    for (const [name, ageDays] of [['old.jsonl', 30], ['fresh.jsonl', 1]]) {
      const f = path.join(d, name); fs.writeFileSync(f, '{}\n');
      const t = new Date(now - ageDays * 86400000); fs.utimesSync(f, t, t);
    }
    const res = sweepTelemetryDir(d, { now: () => now });
    expect(res.removed).toBe(1);
    expect(fs.readdirSync(d)).toEqual(['fresh.jsonl']);
  });

  // V5-19 #167 the cleanup backlog is bounded per sweep, so one pass never stalls a hook
  it('one sweep removes at most maxRemovals files even when more are eligible', () => {
    const root = tmp();
    const d = telemetryDirFor(root); fs.mkdirSync(d, { recursive: true });
    for (let i = 0; i < 10; i += 1) {
      const f = path.join(d, `s${i}.jsonl`); fs.writeFileSync(f, '{}\n');
      const t = new Date(Date.now() - 40 * 86400000); fs.utimesSync(f, t, t);
    }
    expect(sweepTelemetryDir(d, { maxRemovals: 3 }).removed).toBe(3);
    expect(fs.readdirSync(d)).toHaveLength(7);
  });

  // V5-19 #145 project separation: another project root never sees these rows
  it('rows written under one project root are invisible to another root', () => {
    const a = tmp(); const b = tmp();
    appendTelemetryRow(a, 's1', buildTimingRow({ hook: 'h.mjs', traceId: 't-a', spanId: 'x', goalId: 'G-A' }));
    expect(buildTimeline({ projectRoot: a }).tracesTotal).toBe(1);
    expect(buildTimeline({ projectRoot: b }).tracesTotal).toBe(0);
    expect(telemetryDirFor(a)).not.toBe(telemetryDirFor(b));
  });
});
