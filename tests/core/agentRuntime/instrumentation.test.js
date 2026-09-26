/**
 * instrumentation.test.js (TASK-008, SPEC §5 DF2-FR07, DF-FR08) —
 * live telemetry wiring for agentRuntime: supervisor emits one
 * execution.* root span per run, adapters own tool.* child spans, and
 * diagnostics owns the model.* / verification.completed emit helpers.
 * Every record is asserted through the REAL validateSemanticRecord and
 * trace linkage is asserted by resolving parent_span_id against actual
 * emitted spans — not by string-matching names.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createSupervisor } from '../../../src/core/agentRuntime/supervisor.js';
import { emitModelAttempt, emitVerificationCompleted } from '../../../src/core/agentRuntime/diagnostics.js';
import { createRecorder } from '../../../src/core/observability/emit/recorder.js';
import { validateSemanticRecord } from '../../../src/core/observability/schema/validate.js';
import { SEMANTIC_REGISTRY, REASON_CODES } from '../../../src/core/observability/schema/registry.js';

const LIVE_CONFIG = { observability: { stage: 'default' }, enabled: true };
const OFF_CONFIG = { observability: { stage: 'off' }, enabled: true };

async function tmpdir(prefix = 'ukit-instr-') {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

/**
 * Recorder whose emit() is wrapped to capture candidates + results, and
 * whose writer re-validates each post-gate record (what actually reaches
 * disk) through the REAL validateSemanticRecord.
 */
function spyRecorder({ root, config, writer } = {}) {
  const emitted = [];    // raw candidates handed to emit()
  const results = [];    // emit() return values
  const written = [];    // records that reached the writer (post-gate)
  const validations = [];// validateSemanticRecord output per written record
  const sink = typeof writer === 'function' ? writer : async () => ({ ok: true });
  const write = async (record) => {
    written.push(record);
    validations.push(validateSemanticRecord(record));
    return sink(record);
  };
  const base = createRecorder({ root, config, writer: write });
  const emit = base.emit;
  return {
    ...base,
    emitted,
    results,
    written,
    validations,
    emit(record) {
      emitted.push(record);
      const result = emit(record);
      results.push(result);
      return result;
    },
  };
}

function memoryWriter() {
  const written = [];
  return {
    written,
    write: async (record) => {
      written.push(record);
      return { ok: true };
    },
  };
}

function fakeProc(pid = 4242) {
  const proc = new EventEmitter();
  proc.pid = pid;
  proc.stdout = new PassThrough();
  proc.stderr = new PassThrough();
  proc.killed = false;
  proc.exitCode = null;
  return proc;
}

function makeSpec(overrides = {}) {
  return {
    operationId: 'op-1',
    command: 'echo hi',
    sideEffectClass: 'read_only',
    attempt: 1,
    ...overrides,
  };
}

async function waitFor(predicate, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = predicate();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
}

const byName = (emitted, name) => emitted.filter((r) => r.semantic_name === name);

/**
 * Assert the emit gate accepted every candidate and every post-gate
 * record the writer saw is validateSemanticRecord-clean.
 */
async function expectAllValid(rec) {
  await rec.flush();
  expect(rec.results.length).toBeGreaterThan(0);
  for (const r of rec.results) {
    expect(r.status, `emit returned ${r.status}/${r.reason}`).toBe('accepted');
  }
  expect(rec.written.length).toBe(rec.results.length);
  rec.written.forEach((record, i) => {
    const v = rec.validations[i];
    expect(v?.ok, `record ${record.semantic_name} invalid: ${v?.errors?.join('; ')}`).toBe(true);
  });
}

/** Assert ≥90% of span records share the run's trace_id and parents resolve. */
function expectTraceLinkage(emitted, traceId) {
  const spanRecords = emitted.filter((r) => typeof r.span_id === 'string');
  expect(spanRecords.length).toBeGreaterThan(0);
  const linked = spanRecords.filter((r) => r.trace_id === traceId);
  expect(linked.length / spanRecords.length).toBeGreaterThanOrEqual(0.9);
  const knownSpanIds = new Set(spanRecords.map((r) => r.span_id));
  for (const record of spanRecords) {
    if (record.parent_span_id == null) continue;
    expect(
      knownSpanIds.has(record.parent_span_id),
      `orphan parent ${record.parent_span_id} on ${record.semantic_name}`,
    ).toBe(true);
  }
}

describe('agentRuntime instrumentation (TASK-008 / DF2-FR07)', () => {
  let savedEnv;

  beforeEach(() => {
    savedEnv = process.env.UKIT_AGENT_ID;
    delete process.env.UKIT_AGENT_ID;
  });

  afterEach(() => {
    if (savedEnv === undefined) delete process.env.UKIT_AGENT_ID;
    else process.env.UKIT_AGENT_ID = savedEnv;
  });

  it('1. supervisor run → execution.completed root + tool.completed child; model child shares the trace', async () => {
    const root = await tmpdir();
    const rec = spyRecorder({ root: path.join(root, 'segments'), config: LIVE_CONFIG, writer: memoryWriter().write });
    const proc = fakeProc();
    const supervisor = createSupervisor({
      runtimeDir: path.join(root, 'runtime'),
      config: LIVE_CONFIG,
      telemetry: { recorder: rec },
      spawnImpl: () => proc,
    });

    const started = await supervisor.start(makeSpec());
    expect(started.unsupported).toBeUndefined();
    expect(typeof started.telemetry?.trace_id).toBe('string');
    expect(typeof started.telemetry?.span_id).toBe('string');

    // A model attempt joins the run through the propagated span context —
    // the convention downstream hosts use (diagnostics emit helper).
    emitModelAttempt(rec, {
      ctx: started.telemetry,
      durationMs: 12,
      resource: { value: 512, source: 'PROVIDER' },
      attemptIndex: 1,
    });
    emitVerificationCompleted(rec, {
      ctx: started.telemetry,
      outcome: 'passed',
      durationMs: 3,
    });

    proc.emit('exit', 0, null);
    await waitFor(() => byName(rec.emitted, 'execution.completed').length === 1);
    await supervisor.close();

    const execStarted = byName(rec.emitted, 'execution.started');
    const execDone = byName(rec.emitted, 'execution.completed');
    const toolStarted = byName(rec.emitted, 'tool.started');
    const toolDone = byName(rec.emitted, 'tool.completed');
    const modelDone = byName(rec.emitted, 'model.completed');
    const verification = byName(rec.emitted, 'verification.completed');

    expect(execStarted).toHaveLength(1);
    expect(execDone).toHaveLength(1);
    expect(toolStarted).toHaveLength(1);
    expect(toolDone).toHaveLength(1);
    expect(modelDone).toHaveLength(1);
    expect(verification).toHaveLength(1);

    const traceId = execStarted[0].trace_id;
    expect(started.telemetry.trace_id).toBe(traceId);
    // Root span: started and ended share span_id, no parent.
    expect(execDone[0].span_id).toBe(execStarted[0].span_id);
    expect(execStarted[0].parent_span_id).toBeNull();
    // Children parent to the execution span, not to each other.
    expect(toolStarted[0].parent_span_id).toBe(execStarted[0].span_id);
    expect(toolDone[0].span_id).toBe(toolStarted[0].span_id);
    expect(modelDone[0].parent_span_id).toBe(execStarted[0].span_id);
    // execution_id is one value for the whole run.
    const execIds = new Set(rec.emitted.map((r) => r.execution_id));
    expect(execIds.size).toBe(1);
    // Durations are measured and positive on completed spans.
    expect(execDone[0].payload.duration_ms).toBeGreaterThan(0);
    expect(toolDone[0].payload.duration_ms).toBeGreaterThan(0);
    expect(modelDone[0].payload.duration_ms).toBeGreaterThan(0);
    // DF-FR08: observed provider usage keeps its provenance.
    expect(modelDone[0].payload.resource).toEqual({ value: 512, source: 'PROVIDER' });
    expect(modelDone[0].payload.telemetry_complete).toBe(true);

    await expectAllValid(rec);
    expectTraceLinkage(rec.emitted, traceId);
  });

  it('2. model attempt without provider usage → UNKNOWN resource + telemetry_complete:false', async () => {
    const rec = spyRecorder({ config: LIVE_CONFIG });
    const ctx = { trace_id: 'trace-hb', span_id: 'span-root', execution_id: 'exec-hb' };
    emitModelAttempt(rec, { ctx, durationMs: 5, attemptIndex: 1 });

    const done = byName(rec.emitted, 'model.completed');
    expect(done).toHaveLength(1);
    expect(done[0].payload.resource).toEqual({ value: null, source: 'UNKNOWN' });
    expect(done[0].payload.telemetry_complete).toBe(false);
    await expectAllValid(rec);
  });

  it('2b. model failure carries registry error_code and keeps UNKNOWN honest', async () => {
    const rec = spyRecorder({ config: LIVE_CONFIG });
    const ctx = { trace_id: 'trace-mf', span_id: 'span-root', execution_id: 'exec-mf' };
    emitModelAttempt(rec, { ctx, ok: false, errorCode: 'MODEL_ERROR', durationMs: 2, attemptIndex: 2 });

    const failed = byName(rec.emitted, 'model.failed');
    expect(failed).toHaveLength(1);
    expect(failed[0].payload.error_code).toBe('MODEL_ERROR');
    expect(REASON_CODES.MODEL_ERROR).toBeDefined();
    expect(failed[0].payload.attempt_index).toBe(2);
    await expectAllValid(rec);
  });

  it('3. tool exits non-zero → tool.failed + execution.failed with registry error_code', async () => {
    const root = await tmpdir();
    const rec = spyRecorder({ root: path.join(root, 'segments'), config: LIVE_CONFIG, writer: memoryWriter().write });
    const proc = fakeProc();
    const supervisor = createSupervisor({
      runtimeDir: path.join(root, 'runtime'),
      config: LIVE_CONFIG,
      telemetry: { recorder: rec },
      spawnImpl: () => proc,
    });

    await supervisor.start(makeSpec());
    proc.emit('exit', 2, null);
    await waitFor(() => byName(rec.emitted, 'execution.failed').length === 1);
    await supervisor.close();

    const toolFailed = byName(rec.emitted, 'tool.failed');
    const execFailed = byName(rec.emitted, 'execution.failed');
    expect(toolFailed).toHaveLength(1);
    expect(execFailed).toHaveLength(1);
    // Registry vocabulary only — never a free-text reason.
    expect(REASON_CODES[toolFailed[0].payload.error_code]).toBeDefined();
    expect(/^[A-Z][A-Z0-9_]+$/.test(toolFailed[0].payload.error_code)).toBe(true);
    expect(REASON_CODES[execFailed[0].payload.error_code]).toBeDefined();
    expect(toolFailed[0].payload.duration_ms).toBeGreaterThan(0);
    expect(execFailed[0].payload.duration_ms).toBeGreaterThan(0);
    // Span pair closed: started+failed share the span_id under the root.
    const toolStarted = byName(rec.emitted, 'tool.started');
    expect(toolFailed[0].span_id).toBe(toolStarted[0].span_id);
    expect(toolFailed[0].parent_span_id).toBe(execFailed[0].span_id);
    await expectAllValid(rec);
  });

  it('4. agent_id comes from UKIT_AGENT_ID env; absent env → field absent', async () => {
    process.env.UKIT_AGENT_ID = 'agent-alpha';
    const root = await tmpdir();
    const rec = spyRecorder({ root: path.join(root, 'segments'), config: LIVE_CONFIG, writer: memoryWriter().write });
    const proc = fakeProc();
    const supervisor = createSupervisor({
      runtimeDir: path.join(root, 'runtime'),
      config: LIVE_CONFIG,
      telemetry: { recorder: rec },
      spawnImpl: () => proc,
    });
    await supervisor.start(makeSpec());
    proc.emit('exit', 0, null);
    await waitFor(() => byName(rec.emitted, 'execution.completed').length === 1);
    await supervisor.close();

    expect(rec.emitted.length).toBeGreaterThan(0);
    for (const record of rec.emitted) {
      expect(record.agent_id).toBe('agent-alpha');
    }

    // Absent env → field absent entirely (not '', not null).
    delete process.env.UKIT_AGENT_ID;
    const rec2 = spyRecorder({ config: LIVE_CONFIG });
    const proc2 = fakeProc();
    const root2 = await tmpdir();
    const supervisor2 = createSupervisor({
      runtimeDir: path.join(root2, 'runtime'),
      config: LIVE_CONFIG,
      telemetry: { recorder: rec2 },
      spawnImpl: () => proc2,
    });
    await supervisor2.start(makeSpec({ operationId: 'op-2' }));
    proc2.emit('exit', 0, null);
    await waitFor(() => byName(rec2.emitted, 'execution.completed').length === 1);
    await supervisor2.close();
    for (const record of rec2.emitted) {
      expect('agent_id' in record).toBe(false);
    }
    await expectAllValid(rec2);
  });

  it('5. stage off → zero accepted records; run path unimpeded', async () => {
    const root = await tmpdir();
    const w = memoryWriter();
    const rec = spyRecorder({ root: path.join(root, 'segments'), config: OFF_CONFIG, writer: w.write });
    const proc = fakeProc();
    const supervisor = createSupervisor({
      runtimeDir: path.join(root, 'runtime'),
      config: { enabled: true, observability: { stage: 'off' } },
      telemetry: { recorder: rec },
      spawnImpl: () => proc,
    });

    const started = await supervisor.start(makeSpec());
    expect(started.unsupported).toBeUndefined();
    proc.emit('exit', 0, null);
    const result = await rec.flush();
    await supervisor.close();

    expect(result.status).toBe('ok');
    expect(w.written).toHaveLength(0);
    const health = rec.health();
    expect(health.accepted).toBe(0);
    expect(health.dropped_stage_off).toBeGreaterThan(0);
  });

  it('6. writer failure never propagates — run completes, health shows the drop', async () => {
    const root = await tmpdir();
    const rec = spyRecorder({
      root: path.join(root, 'segments'),
      config: LIVE_CONFIG,
      writer: async () => { throw new Error('disk exploded'); },
    });
    const proc = fakeProc();
    const supervisor = createSupervisor({
      runtimeDir: path.join(root, 'runtime'),
      config: LIVE_CONFIG,
      telemetry: { recorder: rec },
      spawnImpl: () => proc,
    });

    const started = await supervisor.start(makeSpec());
    expect(started.unsupported).toBeUndefined();
    proc.emit('exit', 0, null);
    await waitFor(() => byName(rec.emitted, 'execution.completed').length === 1);
    const result = await rec.flush();
    await supervisor.close();

    expect(result.status).toBe('error');
    const health = rec.health();
    expect(health.write_failures).toBeGreaterThan(0);
    expect(health.dropped_write).toBeGreaterThan(0);
  });

  it('7. launch-disabled preflight → execution.blocked with reason_code, no completed span', async () => {
    const root = await tmpdir();
    const rec = spyRecorder({ root: path.join(root, 'segments'), config: LIVE_CONFIG, writer: memoryWriter().write });
    const supervisor = createSupervisor({
      runtimeDir: path.join(root, 'runtime'),
      config: { enabled: false }, // decisionRuntime.supervisor off → launches disabled
      telemetry: { recorder: rec },
      spawnImpl: () => fakeProc(),
    });

    const result = await supervisor.start(makeSpec());
    expect(result.unsupported).toBe(true);
    expect(result.code).toBe('launch_disabled');
    await supervisor.close();

    const blocked = byName(rec.emitted, 'execution.blocked');
    expect(blocked).toHaveLength(1);
    expect(REASON_CODES[blocked[0].payload.reason_code]).toBeDefined();
    expect(blocked[0].payload.reason_code).toBe('GATE_BLOCKED');
    expect(byName(rec.emitted, 'execution.completed')).toHaveLength(0);
    expect(byName(rec.emitted, 'execution.failed')).toHaveLength(0);
    // The blocked record still joins a trace — flight recorder keeps refusals.
    expect(typeof blocked[0].trace_id).toBe('string');
    await expectAllValid(rec);
  });

  it('8. every emitted semantic name is registry-backed (execution/tool/model/verification)', async () => {
    const root = await tmpdir();
    const rec = spyRecorder({ root: path.join(root, 'segments'), config: LIVE_CONFIG, writer: memoryWriter().write });
    const proc = fakeProc();
    const supervisor = createSupervisor({
      runtimeDir: path.join(root, 'runtime'),
      config: LIVE_CONFIG,
      telemetry: { recorder: rec },
      spawnImpl: () => proc,
    });
    const started = await supervisor.start(makeSpec());
    emitModelAttempt(rec, { ctx: started.telemetry, durationMs: 1, attemptIndex: 1 });
    emitVerificationCompleted(rec, { ctx: started.telemetry, outcome: 'failed', reasonCode: 'GATE_BLOCKED' });
    proc.emit('exit', 0, null);
    await waitFor(() => byName(rec.emitted, 'execution.completed').length === 1);
    await supervisor.close();

    const names = new Set(rec.emitted.map((r) => r.semantic_name));
    for (const name of names) {
      expect(SEMANTIC_REGISTRY[name], `${name} not in registry`).toBeDefined();
    }
    expect([...names].some((n) => n.startsWith('execution.'))).toBe(true);
    expect([...names].some((n) => n.startsWith('tool.'))).toBe(true);
    expect([...names].some((n) => n.startsWith('model.'))).toBe(true);
    expect(names.has('verification.completed')).toBe(true);
  });
});
