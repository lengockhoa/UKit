import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

import {
  getRecorder,
  flushAllRecorders,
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

describe('lifecycle — memoized recorder, exit flush, health (DF2-FR05)', () => {
  it('memoizes per project root — same root same instance, different root different', () => {
    const a = tmp();
    const b = tmp();
    const r1 = getRecorder({ projectRoot: a, config: STAGED });
    const r2 = getRecorder({ projectRoot: a, config: OFF });
    const r3 = getRecorder({ projectRoot: b, config: STAGED });
    expect(r1).toBe(r2); // memoized on (segment root, boot) — later config objects do not replace it
    expect(r3).not.toBe(r1);
  });

  it('exit drain honours the deadline — slow writer yields partial, never a hang', async () => {
    const root = tmp();
    const slowWriter = vi.fn(() => new Promise(() => {})); // never resolves
    const recorder = getRecorder({
      projectRoot: root,
      config: STAGED,
      recorderOpts: { writer: slowWriter },
    });
    recorder.emit(rec(1));
    await flushAllRecorders({ deadlineMs: 50 });
    const h = recorderHealth();
    expect(h.last_flush.status).toBe('partial');
    expect(h.last_flush.reason).toBe('deadline');
    expect(slowWriter).toHaveBeenCalledTimes(1);
  });

  it('stage off: emit drops stage-off, zero disk writes, health still counts', async () => {
    const root = tmp();
    const recorder = getRecorder({ projectRoot: root, config: OFF });
    expect(recorder.emit(rec(1))).toEqual({ status: 'dropped', reason: 'stage-off' });
    await recorder.flush();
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
    recorder.emit(rec(1));
    recorder.emit(rec(2));
    const evicted = recorder.emit(rec(3)); // queue bound 2 → oldest evicted
    expect(evicted).toEqual({ status: 'dropped', reason: 'queue-full' });
    await flushAllRecorders(); // the drain a process makes before it exits; it creates the folder a fresh project lacks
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

  it('resetForTests clears memoized recorders', () => {
    const root = tmp();
    const r1 = getRecorder({ projectRoot: root, config: STAGED });
    resetForTests();
    expect(getRecorder({ projectRoot: root, config: STAGED })).not.toBe(r1);
  });
});
