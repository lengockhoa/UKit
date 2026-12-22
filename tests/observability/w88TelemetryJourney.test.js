// W8-8: telemetry diagnostic journey (V5-19) — schema, sink, retention, identity,
// pending/stale state, fallback and the installed CLI entry. Temp project roots only.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildTimeline, renderTimeline } from '../../src/core/observability/support/timeline.js';
import { adaptHookTelemetryEvent } from '../../src/core/observability/adapters/hookTelemetryAdapter.js';
import { createAdapterContext } from '../../src/core/observability/adapters/common.js';
import { detectHost, probeHostAdapter, listHostAdapters, HOST_NAMES } from '../../src/core/agentRuntime/adapters.js';
import {
  TELEMETRY_VERSION, buildTimingRow, telemetryDirFor, appendTelemetryRow, recordHookTiming, sweepTelemetryDir,
} from '../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';
import { resolveGoalContext, traceIdFor, createHookTrace, startSpan } from '../../template_project/.claude/ukit/runtime/hook-span.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TEL = path.join(ROOT, 'template_project/.claude/ukit/runtime/hook-telemetry.mjs');
const BIN = path.join(ROOT, 'bin/ukit');
const dirs = [];
const tmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w88t-'))); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const writeRows = (root, session, rows) => {
  const d = telemetryDirFor(root); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${session}.jsonl`), rows.map((r) => (typeof r === 'string' ? `${r}\n` : `${JSON.stringify(r)}\n`)).join(''));
};
const readRows = (root, session) => fs.readFileSync(path.join(telemetryDirFor(root), `${session}.jsonl`), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const row = (o = {}) => ({ v: 1, ts: 1000, hook: 'a.mjs', hookEvent: 'PreToolUse', elapsedMs: 5, outcome: 'ok', traceId: 'trace-1', spanId: 'span-1', goalId: 'G-1', ...o });
const seedMission = (root, { sessions = {}, activeSessions } = {}) => {
  const m = path.join(root, '.ukit/storage/mission');
  fs.mkdirSync(path.join(m, 'M-1'), { recursive: true });
  fs.writeFileSync(path.join(m, 'active.json'), JSON.stringify({ v: 1, activeMissionId: 'M-1', ...(activeSessions ? { sessions: activeSessions } : {}) }));
  fs.writeFileSync(path.join(m, 'M-1/goal-fold.json'), JSON.stringify({ seq: 1, sessions }));
};
const cli = (cwd, args) => {
  const home = tmp();
  const r = spawnSync(process.execPath, [BIN, 'telemetry', ...args], { cwd, encoding: 'utf8', timeout: 30000, env: { ...process.env, HOME: home, USERPROFILE: home } });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

describe('V5-19 existing schema, sink and retention', () => {
  // V5-19 #43
  it('the row schema is the fixed v1 allowlist and unknown or payload fields never reach the sink', () => {
    const r = buildTimingRow({ ts: 5, event: 'PreToolUse', tool: 'Bash', hook: 'h.sh', elapsedMs: 3.4, prompt: 'SECRET', tool_input: { cmd: 'x' }, traceId: 't', spanId: 's' });
    expect(TELEMETRY_VERSION).toBe(1);
    expect(Object.keys(r).sort()).toEqual(['elapsedMs', 'hook', 'hookEvent', 'outcome', 'spanId', 'toolName', 'toolUseId', 'traceId', 'ts', 'v']);
    expect(r).toMatchObject({ v: 1, ts: 5, elapsedMs: 3, outcome: 'ok', toolUseId: null });
    expect(JSON.stringify(r)).not.toContain('SECRET');
  });

  // V5-19 #43
  it('the sink is one jsonl file per sanitized session under the project hook-latency cache', () => {
    const root = tmp();
    expect(telemetryDirFor(root)).toBe(path.join(root, '.ukit', 'storage', 'cache', 'hook-latency'));
    expect(appendTelemetryRow(root, 'sess:1/x', buildTimingRow({ hook: 'h' }))).toBe(true);
    expect(fs.readdirSync(telemetryDirFor(root)).filter((f) => f.endsWith('.jsonl'))).toEqual(['sess_1_x.jsonl']);
  });

  // V5-19 #43
  it('retention removes session files past the age horizon and the oldest past the file cap but keeps fresh ones', () => {
    const root = tmp(); const dir = telemetryDirFor(root); fs.mkdirSync(dir, { recursive: true });
    const now = Date.now();
    const put = (name, ageMs) => { const f = path.join(dir, name); fs.writeFileSync(f, '{}\n'); const t = new Date(now - ageMs); fs.utimesSync(f, t, t); };
    put('old.jsonl', 15 * 24 * 3600e3); put('a.jsonl', 3000); put('b.jsonl', 2000); put('c.jsonl', 1000); put('notes.txt', 99 * 24 * 3600e3);
    expect(sweepTelemetryDir(dir, { now: () => now })).toEqual({ scanned: 4, removed: 1 });
    expect(fs.readdirSync(dir).sort()).toEqual(['a.jsonl', 'b.jsonl', 'c.jsonl', 'notes.txt']);
    expect(sweepTelemetryDir(dir, { now: () => now, maxFiles: 2 }).removed).toBe(1);
    expect(fs.readdirSync(dir).sort()).toEqual(['b.jsonl', 'c.jsonl', 'notes.txt']);
  });
});

describe('V5-19 identifiers and causal links', () => {
  // V5-19 #70
  it('the goal id needs the mission pointer and the session fold first; without them the trace falls back to the session', () => {
    const root = tmp();
    expect(resolveGoalContext(root, 's1')).toEqual({ missionId: null, goalId: null });
    const bare = createHookTrace(root, 's1').traceId;
    expect(bare).toBe(traceIdFor({ sessionId: 's1' }));
    seedMission(root, { sessions: { other: { goal: { goalId: 'G-OTHER' } } } });
    expect(resolveGoalContext(root, 's1')).toEqual({ missionId: 'M-1', goalId: null });
    seedMission(root, { sessions: { s1: { goal: { goalId: 'G-7' } } } });
    expect(resolveGoalContext(root, 's1')).toEqual({ missionId: 'M-1', goalId: 'G-7' });
    expect(createHookTrace(root, 's1').traceId).toBe(traceIdFor({ sessionId: 's1', goalId: 'G-7' }));
    expect(createHookTrace(root, 's1').traceId).not.toBe(bare);
  });

  // V5-19 #47 #236
  it('a dispatch span reuses the hook trace of the session and lands in the same timeline as a work row', async () => {
    const root = tmp();
    seedMission(root, { sessions: { s1: { goal: { goalId: 'G-7' } } } });
    const step = createHookTrace(root, 's1').step();
    expect(recordHookTiming({ projectRoot: root, sessionId: 's1', event: 'PreToolUse', hook: 'guard.mjs', elapsedMs: 4, span: step })).toBe(true);
    const sp = await startSpan(root, 's1', 'dispatch:reviewer', { startedAt: Date.now() - 50 });
    expect(await sp.end()).toBe(true);
    expect(await sp.end()).toBe(false);
    const rows = readRows(root, 's1');
    expect(rows).toHaveLength(2);
    expect(rows[1].traceId).toBe(rows[0].traceId);
    expect(rows[1].traceId).toBe(traceIdFor({ sessionId: 's1', goalId: 'G-7' }));
    const [t] = buildTimeline({ projectRoot: root }).traces;
    expect(t.goalId).toBe('G-7');
    expect(t.hooks.map((h) => [h.hook, h.work])).toEqual([['guard.mjs', false], ['dispatch:reviewer', true]]);
    expect(t.summary.totalStepMs).toBe(4);
  });

  // V5-19 #98
  it('goal and mission references stay on every row and on the adapted record', () => {
    const root = tmp();
    seedMission(root, { sessions: { s1: { goal: { goalId: 'G-7' } } } });
    const t = createHookTrace(root, 's1');
    expect(t.chain).toMatchObject({ goalId: 'G-7', missionId: 'M-1' });
    expect(t.step()).toMatchObject({ goalId: 'G-7', missionId: 'M-1', parentSpanId: t.chain.spanId });
    const rec = adaptHookTelemetryEvent(buildTimingRow({ hook: 'h', ts: 1000, ...t.step() }), createAdapterContext({ writerId: 'w', bootId: 'b' }));
    expect(rec.payload.goal_id).toBe('G-7');
    expect(rec.payload.parent_span).toBe(t.chain.spanId);
    expect(rec.trace_id).toBe(t.traceId);
  });

  // V5-19 #72
  it('host identity keeps the per-host markers distinct, explicit identity wins and ambiguity is never guessed', () => {
    expect(HOST_NAMES).toEqual(['omp', 'claude-code', 'codex']);
    expect(detectHost({ CLAUDECODE: '1' })).toBe('claude-code');
    expect(detectHost({ CODEX_SANDBOX: 'seatbelt' })).toBe('codex');
    expect(detectHost({ OMP_SESSION_ID: 'x' })).toBe('omp');
    expect(detectHost({ CLAUDECODE: '1', CODEX_CI: '1' })).toBeNull();
    expect(detectHost({ CLAUDECODE: '1', CODEX_CI: '1', UKIT_HOST: 'codex' })).toBe('codex');
    expect(detectHost({ UKIT_HOST: 'not-a-host' })).toBeNull();
  });

  // V5-19 #125
  it('a host probe reports its exact scope: unknown host, unproven live e2e, missing primitive and windows group kill', () => {
    expect(probeHostAdapter('vim')).toMatchObject({ name: null, supported: 'unsupported', reason: 'unknown_host' });
    expect(probeHostAdapter('codex', { platform: 'darwin' })).toMatchObject({ name: 'codex', supported: 'unsupported-probe', reason: 'live_host_e2e_unproven', completionApi: 'eventStore-journal' });
    expect(probeHostAdapter('codex', { platform: 'darwin', liveHostE2E: true })).toMatchObject({ supported: 'supported', reason: null });
    expect(probeHostAdapter('omp', { platform: 'linux', killImpl: null })).toMatchObject({ supported: 'unsupported', reason: 'host_spawn_unavailable', primitives: { processGroupKill: false } });
    expect(probeHostAdapter('claude-code', { platform: 'win32', liveHostE2E: true }).reason).toBe('process_group_kill_unavailable');
    expect(Object.keys(listHostAdapters({ platform: 'linux' }))).toEqual(HOST_NAMES);
  });
});

describe('V5-19 event identity, replay and older data', () => {
  // V5-19 #101 #111
  it('a replayed row with the same trace, span, hook and time counts once while a changed time is a new event', () => {
    const root = tmp();
    writeRows(root, 's1', [row(), row(), row({ ts: 2000 })]);
    const [t] = buildTimeline({ projectRoot: root }).traces;
    expect(t.hooks.map((h) => h.ts)).toEqual([1000, 2000]);
    expect(t.summary.hooks).toBe(2);
  });

  // V5-19 #97
  it('re-reading unchanged evidence gives the identical timeline', () => {
    const root = tmp();
    writeRows(root, 's1', [row(), row({ spanId: 'span-2', ts: 2000, hook: 'b.mjs', outcome: 'timeout' })]);
    const a = buildTimeline({ projectRoot: root, now: 5000 });
    const b = buildTimeline({ projectRoot: root, now: 5000 });
    expect(b).toEqual(a);
    expect(renderTimeline(b)).toBe(renderTimeline(a));
    expect(a.traces[0].summary.outcomes).toEqual({ timeout: 1 });
  });

  // V5-19 #56
  it('older rows written before span keys existed are still read, grouped as untraced per session', () => {
    const root = tmp();
    writeRows(root, 'legacy', [{ v: 1, ts: 10, hookEvent: 'Stop', hook: 'old.sh', elapsedMs: 7, outcome: 'ok' }]);
    const [t] = buildTimeline({ projectRoot: root }).traces;
    expect(t).toMatchObject({ traceId: 'untraced:legacy', session: 'legacy', goalId: null });
    expect(t.hooks[0]).toMatchObject({ hook: 'old.sh', elapsedMs: 7, spanId: null });
    const rec = adaptHookTelemetryEvent({ v: 1, ts: 10, hookEvent: 'Stop', hook: 'old.sh', elapsedMs: 7 });
    expect(rec.semantic_name).toBe('tool.completed');
    expect(rec).not.toHaveProperty('trace_id');
  });

  // V5-19 #50 #96
  it('a row from a newer format or with no observable identity is rejected at the adapter before any record exists', () => {
    expect(adaptHookTelemetryEvent(row({ v: 2 }))).toBeNull();
    expect(adaptHookTelemetryEvent({ v: 1, ts: 1, elapsedMs: 3 })).toBeNull();
    expect(adaptHookTelemetryEvent('{"v":1}')).toBeNull();
    expect(adaptHookTelemetryEvent(row({ v: 1 }))).not.toBeNull();
  });
});

describe('V5-19 where the task is and why it waits', () => {
  const NOW = 10 * 3600e3;
  const fold = (jobs, dispatches = []) => ({ s1: { goal: { goalId: 'G-1' }, jobs, dispatches } });

  // V5-19 #92
  it('a running job and dispatch of the goal are shown as pending with the dispatch type', () => {
    const root = tmp();
    seedMission(root, { sessions: fold([['job-1', { status: 'running', startedAt: NOW - 60e3 }], ['job-2', { status: 'done', startedAt: NOW - 60e3 }]], [['d-1', { status: 'running', startedAt: NOW - 1000, subagentType: 'code-reviewer' }]]) });
    writeRows(root, 's1', [row()]);
    const [t] = buildTimeline({ projectRoot: root, now: NOW }).traces;
    expect(t.pending).toEqual([{ kind: 'job', id: 'job-1', status: 'pending', reason: 'waiting for this job to end', runningMin: expect.any(Number) }, { kind: 'dispatch', id: 'd-1', status: 'pending', reason: 'waiting for this dispatch to end', runningMin: expect.any(Number), label: 'code-reviewer' }]);
    const text = renderTimeline({ traces: [t], tracesTotal: 1 });
    expect(text).toContain('  pending job job-1');
    expect(text).toContain('  pending dispatch d-1 (code-reviewer)');
    expect(text).not.toContain('job-2');
  });

  // V5-19 #113 #116
  it('the stale condition is a running receipt past six hours: younger is pending, older is stale with its age', () => {
    const root = tmp();
    const six = 6 * 3600e3;
    seedMission(root, { sessions: fold([['young', { status: 'running', startedAt: NOW - six + 60e3 }], ['old', { status: 'running', startedAt: NOW - six - 120e3 }]]) });
    writeRows(root, 's1', [row()]);
    const [t] = buildTimeline({ projectRoot: root, now: NOW }).traces;
    expect(t.pending.map((p) => p.id)).toEqual(['young']);
    expect(t.stale).toEqual([{ kind: 'job', id: 'old', status: 'stale', ageMin: 362 }]);
    expect(renderTimeline({ traces: [t], tracesTotal: 1 })).toContain('stale job old running 362min with no end receipt — check the host task before any retry');
  });

  // V5-19 #114
  it('pending and stale receipts are linked only to the trace of their own goal', () => {
    const root = tmp();
    seedMission(root, { sessions: fold([['job-1', { status: 'running', startedAt: NOW - 1000 }]]) });
    writeRows(root, 's1', [row(), row({ traceId: 'trace-2', spanId: 'x', goalId: 'G-2', ts: 500 })]);
    const byTrace = Object.fromEntries(buildTimeline({ projectRoot: root, now: NOW }).traces.map((t) => [t.traceId, t]));
    expect(byTrace['trace-1'].pending.map((p) => p.id)).toEqual(['job-1']);
    expect(byTrace['trace-2'].pending).toEqual([]);
  });
});

describe('V5-19 failure semantics, provenance and fallback', () => {
  // V5-19 #119 #130
  it('an unmeasured duration stays unknown end to end and a failed outcome keeps its exact cause', () => {
    const r = buildTimingRow({ hook: 'h', elapsedMs: undefined, outcome: 'timeout' });
    expect(r.elapsedMs).toBeNull();
    const ctx = createAdapterContext({ writerId: 'adapter-hook-telemetry', bootId: 'boot-1' });
    const rec = adaptHookTelemetryEvent({ ...r, ts: 1000 }, ctx);
    expect(rec).toMatchObject({ semantic_name: 'tool.failed', writer_id: 'adapter-hook-telemetry', boot_id: 'boot-1', sequence: 1 });
    expect(rec.payload).toMatchObject({ outcome: 'timeout', duration_ms: null, telemetry_complete: false, resource: { value: null, source: 'UNKNOWN' } });
    const root = tmp();
    writeRows(root, 's1', [{ ...r, ts: 1000 }]);
    const tl = buildTimeline({ projectRoot: root });
    expect(tl.traces[0].summary).toMatchObject({ failures: 1, stepP50Ms: null, totalStepMs: null });
    expect(renderTimeline(tl)).toContain('step p50=no_data p95=no_data total=no_data');
  });

  // V5-19 #209 #240
  it('an unwritable telemetry target returns false without throwing and a torn line is skipped on read', () => {
    const root = tmp();
    fs.mkdirSync(path.join(root, '.ukit/storage/cache'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit/storage/cache/hook-latency'), 'not a dir');
    expect(appendTelemetryRow(root, 's1', buildTimingRow({ hook: 'h' }))).toBe(false);
    expect(recordHookTiming({ projectRoot: root, sessionId: 's1', hook: 'h' })).toBe(false);
    const ok = tmp();
    writeRows(ok, 's1', [row(), '{"v":1,"ts":', row({ spanId: 'span-2', ts: 3000 })]);
    expect(buildTimeline({ projectRoot: ok }).traces[0].hooks.map((h) => h.ts)).toEqual([1000, 3000]);
  });

  // V5-19 #218
  it('a non-object row is refused before the sink directory is created', () => {
    const root = tmp();
    expect(appendTelemetryRow(root, 's1', null)).toBe(false);
    expect(appendTelemetryRow(root, 's1', 'row')).toBe(false);
    expect(fs.existsSync(telemetryDirFor(root))).toBe(false);
  });

  // V5-19 #225
  it('the denied root never receives a row while another root still does', () => {
    const denied = tmp(); const other = tmp();
    const saved = process.env.UKIT_TELEMETRY_DENY_ROOT;
    process.env.UKIT_TELEMETRY_DENY_ROOT = denied;
    try {
      expect(appendTelemetryRow(path.join(denied, 'sub', '..'), 's1', buildTimingRow({ hook: 'h' }))).toBe(false);
      expect(fs.existsSync(telemetryDirFor(denied))).toBe(false);
      expect(appendTelemetryRow(other, 's1', buildTimingRow({ hook: 'h' }))).toBe(true);
    } finally {
      if (saved === undefined) delete process.env.UKIT_TELEMETRY_DENY_ROOT; else process.env.UKIT_TELEMETRY_DENY_ROOT = saved;
    }
  });
});

describe('V5-19 installed entry points to the owning reader', () => {
  // V5-19 #232 #48 #79
  it('the --finish hook entry writes a goal-traced row that the ukit telemetry timeline CLI reads back', () => {
    const root = tmp();
    seedMission(root, { sessions: { s1: { goal: { goalId: 'G-7' } } }, activeSessions: { s1: { missionId: 'M-1' } } });
    const input = path.join(root, 'in.json');
    fs.writeFileSync(input, JSON.stringify({ session_id: 's1', hook_event_name: 'PreToolUse', tool_name: 'Bash' }));
    const env = { ...process.env, PROJECT_ROOT: root, UKIT_INPUT_FILE: input, UKIT_TEL_START_MS: String(Date.now() - 5), UKIT_TEL_HOOK: 'guard.sh', UKIT_TEL_RC: '2' };
    expect(spawnSync(process.execPath, [TEL, '--finish'], { env, encoding: 'utf8', timeout: 30000 }).status).toBe(0);
    const r = cli(root, ['timeline', '--goal', 'G-7', '--json']);
    expect(r.code).toBe(0);
    const j = JSON.parse(r.out);
    expect(j.tracesTotal).toBe(1);
    expect(j.traces[0]).toMatchObject({ traceId: traceIdFor({ sessionId: 's1', goalId: 'G-7' }), goalId: 'G-7', missionId: 'M-1', session: 's1' });
    expect(j.traces[0].hooks[0]).toMatchObject({ hook: 'guard.sh', event: 'PreToolUse', tool: 'Bash', outcome: 'exit-code' });
    expect(JSON.parse(cli(root, ['timeline', '--goal', 'G-OTHER', '--json']).out).tracesTotal).toBe(0);
  });

  // V5-19 #140
  it('the timeline CLI prints no_data causes and names an empty store instead of fabricating zero', () => {
    const empty = tmp();
    const e = cli(empty, ['timeline']);
    expect(e.code).toBe(0);
    expect(e.out.trim()).toBe('timeline: no hook latency rows found');
    const root = tmp();
    writeRows(root, 's1', [row({ elapsedMs: null })]);
    expect(cli(root, ['timeline']).out).toContain('total=no_data');
    const bad = cli(root, ['timeline', '--bogus']);
    expect(bad.code).toBe(1);
    expect(bad.err).toContain('Unknown telemetry flag(s): --bogus');
  });
});
