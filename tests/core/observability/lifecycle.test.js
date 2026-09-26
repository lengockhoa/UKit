import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

import {
  getRecorder,
  startLifecycle,
  recorderHealth,
  resetForTests,
  observabilityRoot,
  segmentsRoot,
} from '../../../src/core/observability/emit/lifecycle.js';
import { SCHEMA_VERSION } from '../../../src/core/observability/schema/constants.js';

const tmpRoots = [];

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-lifecycle-'));
  tmpRoots.push(dir);
  return dir;
}

beforeEach(() => {
  resetForTests();
});

afterEach(async () => {
  resetForTests();
  vi.useRealTimers();
  while (tmpRoots.length) {
    fs.rmSync(tmpRoots.pop(), { recursive: true, force: true });
  }
});

function rec(sequence, overrides = {}) {
  return {
    record_type: 'fact',
    semantic_name: 'execution.started',
    schema_version: SCHEMA_VERSION,
    record_id: `rec-${sequence}-${crypto.randomBytes(4).toString('hex')}`,
    trace_id: 'trace-rec',
    span_id: `span-${sequence}`,
    parent_span_id: null,
    execution_id: 'exec-rec',
    session_id: 'session-rec',
    project_ref: 'project-rec',
    sequence,
    wall_time_utc: '2026-01-01T00:00:00.010Z',
    monotonic_ns: sequence * 1_000_000,
    importance: 'normal',
    privacy_class: 'private',
    payload: { operation: 'task' },
    ...overrides,
  };
}

const STAGED = { observability: { stage: 'default' } };
const OFF = { observability: { stage: 'off' } };

describe('lifecycle — memoized recorder, interval/exit flush, health (DF2-FR05)', () => {
  it('memoizes per project root — same root same instance, different root different', () => {
    const a = tmp();
    const b = tmp();
    const r1 = getRecorder({ projectRoot: a, config: STAGED });
    const r2 = getRecorder({ projectRoot: a, config: OFF });
    const r3 = getRecorder({ projectRoot: b, config: STAGED });
    expect(r1).toBe(r2); // memoized on (segment root, boot) — later config objects do not replace it
    expect(r3).not.toBe(r1);
  });

  it('interval flush drains the queue into segments/active.jsonl', async () => {
    vi.useFakeTimers();
    const root = tmp();
    const recorder = getRecorder({ projectRoot: root, config: STAGED });
    startLifecycle({ projectRoot: root, config: STAGED, recorder });
    expect(recorder.emit(rec(1))).toEqual({ status: 'accepted' });
    const activePath = path.join(segmentsRoot(root), 'active.jsonl');
    expect(fs.existsSync(activePath)).toBe(false);
    await vi.advanceTimersByTimeAsync(30_000); // default interval
    const inFlight = recorderHealth().in_flight;
    if (inFlight) await inFlight; // real fs work outlives fake-timer microtask yield
    const lines = fs.readFileSync(activePath, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]).semantic_name).toBe('execution.started');
  });

  it('exit flush honours the deadline — slow writer yields partial, never a hang', async () => {
    const root = tmp();
    const slowWriter = vi.fn(() => new Promise(() => {})); // never resolves
    const recorder = getRecorder({
      projectRoot: root,
      config: STAGED,
      recorderOpts: { writer: slowWriter },
    });
    const lifecycle = startLifecycle({
      projectRoot: root,
      config: STAGED,
      recorder,
      flushIntervalMs: 600_000,
      exitDeadlineMs: 50,
    });
    recorder.emit(rec(1));
    process.emit('beforeExit', 0); // simulate exit signal path
    const t0 = Date.now();
    await lifecycle.stop(); // awaits the in-flight exit flush
    expect(Date.now() - t0).toBeLessThan(1000);
    const h = recorderHealth();
    expect(h.last_flush.status).toBe('partial');
    expect(h.last_flush.reason).toBe('deadline');
    expect(slowWriter).toHaveBeenCalledTimes(1);
  });

  it('registers crash capture at start with observability root + recorder ids; dispose on stop', async () => {
    const root = tmp();
    const dispose = vi.fn();
    const capture = vi.fn(() => ({ ok: true, dispose }));
    const lifecycle = startLifecycle({
      projectRoot: root,
      config: STAGED,
      registerCrashCapture: capture,
      flushIntervalMs: 600_000,
    });
    expect(capture).toHaveBeenCalledTimes(1);
    const arg = capture.mock.calls[0][0];
    expect(arg.root).toBe(observabilityRoot(root));
    expect(typeof arg.bootId).toBe('string');
    expect(arg.bootId.length).toBeGreaterThan(0);
    expect(typeof arg.writerId).toBe('string');
    await lifecycle.stop();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('stage off: emit drops stage-off, zero disk writes, health still counts', async () => {
    const root = tmp();
    const recorder = getRecorder({ projectRoot: root, config: OFF });
    const lifecycle = startLifecycle({
      projectRoot: root,
      config: OFF,
      recorder,
      flushIntervalMs: 10,
    });
    expect(recorder.emit(rec(1))).toEqual({ status: 'dropped', reason: 'stage-off' });
    await recorder.flush();
    await lifecycle.stop();
    expect(fs.existsSync(observabilityRoot(root))).toBe(false); // no dirs, no files
    const h = recorderHealth();
    expect(h.stage).toBe('off');
    expect(h.dropped_stage_off).toBe(1);
    expect(h.written).toBe(0);
  });

  it('recorderHealth exposes queue/write/drop/flush counters', async () => {
    const root = tmp();
    const recorder = getRecorder({
      projectRoot: root,
      config: STAGED,
      recorderOpts: { queueSize: 2 },
    });
    startLifecycle({ projectRoot: root, config: STAGED, recorder, flushIntervalMs: 600_000 });
    recorder.emit(rec(1));
    recorder.emit(rec(2));
    const evicted = recorder.emit(rec(3)); // queue bound 2 → oldest evicted
    expect(evicted).toEqual({ status: 'dropped', reason: 'queue-full' });
    await recorder.flush();
    const h = recorderHealth();
    expect(h.stage).toBe('default');
    expect(h.queue_depth).toBe(0);
    expect(h.emitted).toBe(3); // all three emits entered the queue (newest wins)
    expect(h.flushed).toBe(2);
    expect(h.dropped).toBe(1);
    expect(h.dropped_oldest).toBe(1);
    expect(h.write_failures).toBe(0);
    expect(h.flushes).toBe(1);
    expect(h.last_flush.status).toBe('ok');
    expect(h.running).toBe(true);
  });

  it('absent config → stage off, inert recorder, no throw', () => {
    const root = tmp();
    const recorder = getRecorder({ projectRoot: root }); // no config
    expect(recorder.emit(rec(1))).toEqual({ status: 'dropped', reason: 'stage-off' });
    const h = recorderHealth();
    expect(h.stage).toBe('off');
  });

  it('missing projectRoot → disabled recorder per SPEC §8, never throws', async () => {
    const recorder = getRecorder({});
    expect(recorder.emit(rec(1))).toEqual({ status: 'dropped', reason: 'recorder-disabled' });
    await expect(recorder.flush()).resolves.toMatchObject({ status: 'ok', written: 0 });
    const span = recorder.startSpan('trace-x', 'task');
    expect(() => recorder.endSpan(span, 'completed')).not.toThrow();
    const h = recorder.health();
    expect(h.queue_depth).toBe(0);
  });

  it('stop() clears timer + beforeExit + crash handlers — no leaked handles', async () => {
    const root = tmp();
    const beforeExitCount = process.listenerCount('beforeExit');
    const uncaughtCount = process.listenerCount('uncaughtException');
    const sigintCount = process.listenerCount('SIGINT');
    const lifecycle = startLifecycle({ projectRoot: root, config: STAGED });
    expect(process.listenerCount('beforeExit')).toBe(beforeExitCount + 1);
    expect(process.listenerCount('uncaughtException')).toBe(uncaughtCount + 1);
    expect(process.listenerCount('SIGINT')).toBe(sigintCount + 1);
    await lifecycle.stop();
    expect(process.listenerCount('beforeExit')).toBe(beforeExitCount);
    expect(process.listenerCount('uncaughtException')).toBe(uncaughtCount);
    expect(process.listenerCount('SIGINT')).toBe(sigintCount);
    expect(recorderHealth().running).toBe(false);
  });

  it('resetForTests detaches lifecycle and clears memoized recorders', async () => {
    const root = tmp();
    const r1 = getRecorder({ projectRoot: root, config: STAGED });
    const beforeExitCount = process.listenerCount('beforeExit');
    const uncaughtCount = process.listenerCount('uncaughtException');
    startLifecycle({ projectRoot: root, config: STAGED });
    resetForTests();
    expect(process.listenerCount('beforeExit')).toBe(beforeExitCount);
    expect(process.listenerCount('uncaughtException')).toBe(uncaughtCount);
    expect(getRecorder({ projectRoot: root, config: STAGED })).not.toBe(r1);
  });
});
