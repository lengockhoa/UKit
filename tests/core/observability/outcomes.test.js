// TASK-013 — outcome.observed signals (SPEC §5 DF2-FR13, §7, §8).
// recordOutcome({recorder,ref,verdict,kind,source}) emits canonical
// outcome.observed records; `ukit feedback` wires user-correction labels
// through it at write-time — best-effort, never blocking the command.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { recordOutcome } from '../../../src/core/observability/evaluation/outcomes.js';
import { getRecorder, resetForTests, segmentsRoot } from '../../../src/core/observability/emit/lifecycle.js';
import { runFeedback } from '../../../src/cli/commands/feedback.js';

const ON = { observability: { stage: 'default' } };
const OFF = { observability: { stage: 'off' } };

let tmpDir;
let logSpy;
let errSpy;
let savedExitCode;

const manualPath = () => path.join(tmpDir, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl');

function manualLines() {
  if (!fs.existsSync(manualPath())) return [];
  return fs.readFileSync(manualPath(), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

async function persistedOutcomeRecords() {
  const recorder = getRecorder({ projectRoot: tmpDir, config: ON });
  fs.mkdirSync(segmentsRoot(tmpDir), { recursive: true });
  await recorder.flush({ deadlineMs: 5_000 });
  const file = path.join(segmentsRoot(tmpDir), 'active.jsonl');
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line))
    .filter((record) => record.semantic_name === 'outcome.observed');
}

function spyRecorder(config = ON) {
  const recorder = getRecorder({ projectRoot: tmpDir, config });
  const emitted = [];
  const original = recorder.emit.bind(recorder);
  const spy = vi.spyOn(recorder, 'emit').mockImplementation((record) => {
    emitted.push(record);
    return original(record);
  });
  return { recorder, emitted, spy };
}

beforeEach(async () => {
  resetForTests();
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-outcomes-'));
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  savedExitCode = process.exitCode;
  delete process.env.UKIT_SESSION_ID;
});

afterEach(() => {
  resetForTests();
  process.exitCode = savedExitCode; // assignment (not delete) resets on Node
  delete process.env.UKIT_SESSION_ID;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('recordOutcome (DF2-FR13)', () => {
  it('accepted user-correction emits an outcome.observed record', async () => {
    const { emitted } = spyRecorder();
    const recorder = getRecorder({ projectRoot: tmpDir, config: ON });

    const result = recordOutcome({
      recorder,
      ref: { kind: 'trace', value: 'trace-abc' },
      verdict: 'accepted',
      kind: 'user-correction',
      source: 'ukit-feedback',
      sessionId: 'sess-7',
      evidenceRefs: ['sess-7'],
    });

    expect(result).toEqual({ status: 'accepted' });
    expect(emitted).toHaveLength(1);
    const record = emitted[0];
    expect(record.semantic_name).toBe('outcome.observed');
    // Envelope fields are filled inside emit() — the spy sees the raw
    // candidate; persisted() below asserts the landed record instead.
    expect(record.session_id).toBe('sess-7');
    expect(record.payload.verdict).toBe('accepted');
    expect(record.payload.kind).toBe('user-correction');
    expect(record.payload.source).toBe('ukit-feedback');
    expect(record.payload.trace_ref).toBe('trace-abc');
    expect(record.payload.ref).toEqual({ kind: 'trace', value: 'trace-abc' });
    expect(record.payload.evidence_refs).toEqual(['sess-7']);
    // User-entered feedback text never enters the payload.
    expect(JSON.stringify(record.payload)).not.toMatch(/wrong route/);

    const persisted = await persistedOutcomeRecords();
    expect(persisted).toHaveLength(1);
    expect(persisted[0].record_type).toBe('fact');
    expect(persisted[0].payload.verdict).toBe('accepted');
  });

  it('accepts execution refs and snake-case ref keys', () => {
    const { emitted, recorder } = spyRecorder();
    const result = recordOutcome({
      recorder,
      ref: { execution_ref: 'exec-9' },
      verdict: 'revised',
      kind: 'verification',
    });
    expect(result).toEqual({ status: 'accepted' });
    expect(emitted[0].payload.execution_ref).toBe('exec-9');
    expect(emitted[0].payload.ref).toEqual({ kind: 'execution', value: 'exec-9' });
    expect(emitted[0].payload.source).toBe('unknown');
  });

  it("drops invalid verdict 'maybe' as invalid-verdict without emitting", () => {
    const { emitted, recorder } = spyRecorder();
    const result = recordOutcome({
      recorder,
      ref: { trace_ref: 't-1' },
      verdict: 'maybe',
      kind: 'acceptance',
      source: 'test',
    });
    expect(result).toEqual({ status: 'dropped', reason: 'invalid-verdict' });
    expect(emitted).toHaveLength(0);
  });

  it('missing ref emits with ref.kind unresolved — never fabricated', () => {
    const { emitted, recorder } = spyRecorder();
    const result = recordOutcome({
      recorder,
      verdict: 'unknown',
      kind: 'manual',
      source: 'cli',
    });
    expect(result).toEqual({ status: 'accepted' });
    expect(emitted[0].payload.ref).toEqual({ kind: 'unresolved' });
    expect(emitted[0].payload).not.toHaveProperty('trace_ref');
    expect(emitted[0].payload).not.toHaveProperty('execution_ref');
  });

  it('missing/invalid kind drops as invalid-kind', () => {
    const { emitted, recorder } = spyRecorder();
    expect(recordOutcome({ recorder, verdict: 'accepted', kind: 'bogus' }))
      .toEqual({ status: 'dropped', reason: 'invalid-kind' });
    expect(emitted).toHaveLength(0);
  });

  it('missing recorder drops as recorder-missing, never throws', () => {
    const result = recordOutcome({
      recorder: null,
      verdict: 'accepted',
      kind: 'manual',
    });
    expect(result).toEqual({ status: 'dropped', reason: 'recorder-missing' });
  });

  it('off stage reports dropped stage-off via the recorder gate', () => {
    const recorder = getRecorder({ projectRoot: tmpDir, config: OFF });
    const result = recordOutcome({
      recorder,
      verdict: 'accepted',
      kind: 'acceptance',
    });
    expect(result).toEqual({ status: 'dropped', reason: 'stage-off' });
  });
});

describe('ukit feedback outcome emit (DF2-FR13)', () => {
  it('writes the manual line AND emits outcome.observed when stage on', async () => {
    process.env.UKIT_SESSION_ID = 'sess-42';
    const { emitted } = spyRecorder();

    await runFeedback({ projectRoot: tmpDir, argv: ['wrong route'], config: ON });

    expect(logSpy).toHaveBeenCalledWith('feedback recorded');
    expect(errSpy).not.toHaveBeenCalled();
    expect(process.exitCode).toBeUndefined();

    const manual = manualLines();
    expect(manual).toHaveLength(1);
    expect(manual[0].text).toBe('wrong route');
    expect(manual[0].sessionId).toBe('sess-42');

    const outcomes = emitted.filter((r) => r.semantic_name === 'outcome.observed');
    expect(outcomes).toHaveLength(1);
    const payload = outcomes[0].payload;
    expect(payload.kind).toBe('user-correction');
    expect(payload.verdict).toBe('rejected');
    expect(payload.source).toBe('ukit-feedback');
    expect(payload.ref).toEqual({ kind: 'unresolved' });
    expect(payload.evidence_refs).toContain('session:sess-42');
    expect(outcomes[0].session_id).toBe('sess-42');

    // The record is on disk, not only queued in-process.
    const persisted = await persistedOutcomeRecords();
    expect(persisted).toHaveLength(1);
    expect(persisted[0].payload.kind).toBe('user-correction');
  });

  it('stage off still writes the manual line, emits nothing, no error', async () => {
    process.env.UKIT_SESSION_ID = 'sess-off';
    const { emitted } = spyRecorder(OFF);

    await runFeedback({ projectRoot: tmpDir, argv: ['wrong route'], config: OFF });

    expect(logSpy).toHaveBeenCalledWith('feedback recorded');
    expect(errSpy).not.toHaveBeenCalled();
    expect(manualLines()).toHaveLength(1);
    expect(emitted.filter((r) => r.semantic_name === 'outcome.observed')).toHaveLength(0);
    expect(await persistedOutcomeRecords()).toHaveLength(0);
  });

  it('a throwing recorder never breaks the command', async () => {
    const recorder = getRecorder({ projectRoot: tmpDir, config: ON });
    vi.spyOn(recorder, 'emit').mockImplementation(() => {
      throw new Error('boom');
    });

    await runFeedback({ projectRoot: tmpDir, argv: ['still recorded'], config: ON });

    expect(logSpy).toHaveBeenCalledWith('feedback recorded');
    expect(errSpy).not.toHaveBeenCalled();
    expect(manualLines()).toHaveLength(1);
  });
});

// TASK-005 (FR-005): the canonical twin's terminal-emitter seam —
// emitOutcomeObserved records built by buildOutcomeObservedRecord carry the
// ARCH OutcomeRecord fields incl. `enforcement` (advisory on codex) and the
// TASK-003 session-boot request_key; ≥3 terminal emits land ≥3 records.
describe('emitOutcomeObserved terminal-emitter contract (TASK-005, FR-005)', () => {
  const persistedFile = () => path.join(tmpDir, '.ukit', 'storage', 'observability', 'segments', 'active.jsonl');
  const persisted = () => {
    if (!fs.existsSync(persistedFile())) return [];
    return fs.readFileSync(persistedFile(), 'utf8')
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line))
      .filter((record) => record.semantic_name === 'outcome.observed');
  };

  it('≥3 terminal emits land ≥3 outcome.observed records (count assertion)', async () => {
    const { emitOutcomeObserved, buildOutcomeObservedRecord } = await import(
      '../../../template_project/.claude/ukit/runtime/observability-emit.mjs'
    );
    for (const verdict of ['VERIFIED', 'BLOCKED', 'INTERRUPTED']) {
      const record = buildOutcomeObservedRecord({
        outcome: { verdict, source: 'test' },
        projectRoot: tmpDir,
        payload: { session_id: 'sess-t5' },
      });
      const result = await emitOutcomeObserved({ projectRoot: tmpDir, record, config: ON });
      expect(result.status).toBe('written');
    }
    const records = persisted();
    expect(records.length).toBeGreaterThanOrEqual(3);
    expect(records.map((r) => r.payload.verdict)).toEqual(['VERIFIED', 'BLOCKED', 'INTERRUPTED']);
    for (const record of records) {
      expect(record.payload.enforcement).toBe('enforced');
      expect(record.payload.outcomeId).toMatch(/^oc-/);
    }
  });

  it('enforcement derives advisory on codex, enforced otherwise', async () => {
    const { emitOutcomeObserved, buildOutcomeObservedRecord } = await import(
      '../../../template_project/.claude/ukit/runtime/observability-emit.mjs'
    );
    const codexRecord = buildOutcomeObservedRecord({
      outcome: { verdict: 'VERIFIED' },
      projectRoot: tmpDir,
      payload: { session_id: 'sess-t5' },
      engine: 'codex',
    });
    const enforcedRecord = buildOutcomeObservedRecord({
      outcome: { verdict: 'VERIFIED' },
      projectRoot: tmpDir,
      payload: { session_id: 'sess-t5' },
      engine: 'claude-code',
    });
    expect(codexRecord.payload.enforcement).toBe('advisory');
    expect(enforcedRecord.payload.enforcement).toBe('enforced');

    await emitOutcomeObserved({ projectRoot: tmpDir, record: codexRecord, config: ON });
    const [persistedCodex] = persisted();
    expect(persistedCodex.payload.enforcement).toBe('advisory');
  });

  it('request_key matches the session-boot join key for the same session', async () => {
    const { buildOutcomeObservedRecord, sessionBootRequestKey } = await import(
      '../../../template_project/.claude/ukit/runtime/observability-emit.mjs'
    );
    const record = buildOutcomeObservedRecord({
      outcome: { verdict: 'VERIFIED' },
      projectRoot: tmpDir,
      payload: { session_id: 'sess-join' },
    });
    expect(record.payload.request_key).toBe(
      sessionBootRequestKey({ projectRoot: tmpDir, sessionId: 'sess-join' }),
    );
  });
});
