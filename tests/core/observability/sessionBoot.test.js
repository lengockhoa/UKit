import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

// TASK-003 (FR-003, BL-005) — the tests of
// template_project/.claude/ukit/runtime/observability-emit.mjs. A normal
// session boot writes one `execution.started` record into
// .ukit/storage/observability/segments/active.jsonl without
// `ukit telemetry collect`: bounded one-shot emit, never throws.

import {
  emitSessionBoot,
  emitOutcomeObserved,
  sessionBootRequestKey,
} from '../../../template_project/.claude/ukit/runtime/observability-emit.mjs';
import { segmentsRoot } from '../../../src/core/observability/emit/lifecycle.js';
import { validateSemanticRecord } from '../../../src/core/observability/schema/validate.js';

const tmpRoots = [];

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-session-boot-'));
  tmpRoots.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpRoots.length) {
    fs.rmSync(tmpRoots.pop(), { recursive: true, force: true });
  }
});

function activePath(root) {
  return path.join(segmentsRoot(root), 'active.jsonl');
}

function readRecords(root) {
  const file = activePath(root);
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
}

describe('emitSessionBoot — live session-boot emit (FR-003)', () => {
  it('case 1 (happy): writes execution.started into active.jsonl', async () => {
    const root = tmp();
    const result = await emitSessionBoot({
      projectRoot: root,
      engine: 'claude-code',
      sessionId: 'sess-happy-1',
    });
    expect(result.status).toBe('written');

    const records = readRecords(root);
    expect(records).toHaveLength(1);
    const [record] = records;
    expect(record.semantic_name).toBe('execution.started');
    expect(record.payload.engine).toBe('claude-code');
    expect(record.payload.sessionId).toBe('sess-happy-1');
    expect(record.session_id).toBe('sess-happy-1');
    expect(typeof record.payload.ts).toBe('string');
    expect(record.payload.request_key).toBe(
      sessionBootRequestKey({ projectRoot: root, sessionId: 'sess-happy-1' }),
    );
    expect(validateSemanticRecord(record).ok).toBe(true);
  });

  it('case 2 (edge, missing dirs): creates .ukit/storage/observability on a fresh root', async () => {
    const root = tmp();
    expect(fs.existsSync(path.join(root, '.ukit'))).toBe(false);
    const result = await emitSessionBoot({
      projectRoot: root,
      engine: 'omp',
      sessionId: 'sess-fresh-2',
    });
    expect(result.status).toBe('written');
    expect(fs.existsSync(segmentsRoot(root))).toBe(true);
    expect(readRecords(root)).toHaveLength(1);
  });

  it('case 3 (edge, error path): writer failure returns without throwing and writes no partial line', async () => {
    const root = tmp();
    const result = await emitSessionBoot({
      projectRoot: root,
      engine: 'claude-code',
      sessionId: 'sess-fail-3',
      deps: {
        writer: async () => {
          throw new Error('boom');
        },
      },
    });
    expect(result.status).not.toBe('written');
    // The append path died before any line landed — never a partial row.
    expect(readRecords(root)).toHaveLength(0);
  });

  it('case 3b (edge, unwritable target): file blocking the segment root yields a typed drop', async () => {
    const root = tmp();
    // Pre-create a FILE where the segments directory must live: mkdir fails
    // with ENOTDIR on every platform without relying on chmod semantics.
    const storageDir = path.join(root, '.ukit', 'storage', 'observability');
    fs.mkdirSync(storageDir, { recursive: true });
    fs.writeFileSync(path.join(storageDir, 'segments'), 'not-a-dir');
    const result = await emitSessionBoot({
      projectRoot: root,
      engine: 'claude-code',
      sessionId: 'sess-blocked-3',
    });
    expect(result.status).not.toBe('written');
  });

  it('case 3c (edge, kill switch): explicit observability.stage off emits nothing', async () => {
    const root = tmp();
    const result = await emitSessionBoot({
      projectRoot: root,
      engine: 'claude-code',
      sessionId: 'sess-off-3',
      config: { observability: { stage: 'off' } },
    });
    expect(result.status).toBe('dropped');
    expect(result.reason).toBe('stage-off');
    expect(fs.existsSync(activePath(root))).toBe(false);
  });

  it('case 4 (edge, boundary): concurrent emits from two sessions both land as valid JSONL', async () => {
    const root = tmp();
    const [a, b] = await Promise.all([
      emitSessionBoot({ projectRoot: root, engine: 'claude-code', sessionId: 'sess-a-4' }),
      emitSessionBoot({ projectRoot: root, engine: 'omp', sessionId: 'sess-b-4' }),
    ]);
    expect(a.status).toBe('written');
    expect(b.status).toBe('written');

    const records = readRecords(root);
    expect(records).toHaveLength(2);
    const sessionIds = records.map((r) => r.payload.sessionId).sort();
    expect(sessionIds).toEqual(['sess-a-4', 'sess-b-4']);
    for (const record of records) {
      expect(record.semantic_name).toBe('execution.started');
      expect(validateSemanticRecord(record).ok).toBe(true);
    }

    // _state.json bookkeeping stays parseable and consistent.
    const state = JSON.parse(
      fs.readFileSync(path.join(segmentsRoot(root), '_state.json'), 'utf8'),
    );
    expect(typeof state.active_since_ms).toBe('number');
    expect(state.disabled).toBe(false);
  });

  it('emitOutcomeObserved appends a valid outcome.observed record', async () => {
    const root = tmp();
    const result = await emitOutcomeObserved({
      projectRoot: root,
      record: {
        semantic_name: 'outcome.observed',
        session_id: 'sess-out-5',
        payload: { request_key: 'route-abc', verdict: 'accepted' },
      },
    });
    expect(result.status).toBe('written');
    const records = readRecords(root);
    expect(records).toHaveLength(1);
    expect(records[0].semantic_name).toBe('outcome.observed');
    expect(validateSemanticRecord(records[0]).ok).toBe(true);
  });
});
