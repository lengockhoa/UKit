// V5-19 wave-3: compact versioned event schema, origin separation, honest unknown values and stream checks.
// Pure in-memory validation; no network. Requirement ids are named above each case.
import { describe, expect, it } from 'vitest';

import { validateSemanticRecord } from '../../src/core/observability/schema/validate.js';
import { SCHEMA_VERSION } from '../../src/core/observability/schema/constants.js';
import { REASON_CODES } from '../../src/core/observability/schema/registry.js';
import { createRecorder } from '../../src/core/observability/emit/recorder.js';

let seq = 0;
const rec = (o = {}) => ({
  record_type: 'fact', semantic_name: 'execution.completed', schema_version: SCHEMA_VERSION,
  record_id: `r-${++seq}`, boot_id: 'boot-1', writer_id: 'w-1', sequence: seq,
  wall_time_utc: '2026-12-10T10:00:00.000Z', importance: 'normal', privacy_class: 'internal',
  payload: { operation: 'task' }, ...o,
});
const errs = (r, ctx) => validateSemanticRecord(r, ctx).errors.join('\n');

describe('V5-19 compact versioned schema', () => {
  // V5-19 #66 existing identifiers are reused and an incompatible schema version is rejected by name
  it('a record from another schema version is rejected and the current version is accepted', () => {
    expect(validateSemanticRecord(rec()).ok).toBe(true);
    expect(errs(rec({ schema_version: SCHEMA_VERSION + 1 }))).toContain(`unsupported schema version: ${SCHEMA_VERSION + 1}`);
  });

  // V5-19 #66 the envelope is frozen: an unknown top-level field is rejected, an unknown payload field is tolerated
  it('unknown envelope fields reject while unknown payload fields pass', () => {
    expect(errs(rec({ debug_dump: 'x' }))).toContain('unknown envelope field: debug_dump');
    expect(validateSemanticRecord(rec({ payload: { operation: 'task', extra_hint: 1 } })).ok).toBe(true);
  });

  // V5-19 #65 wait and decision causes use a minimal registered label set: an unregistered code is rejected
  it('wait_code and reason_code must come from the registry', () => {
    expect(Object.keys(REASON_CODES)).toEqual(expect.arrayContaining(['WAITING_ON_TOOL', 'WAITING_ON_MODEL', 'WAITING_ON_USER', 'GATE_BLOCKED']));
    expect(validateSemanticRecord(rec({ semantic_name: 'execution.blocked', payload: { wait_code: 'WAITING_ON_USER' } })).ok).toBe(true);
    expect(errs(rec({ semantic_name: 'execution.blocked', payload: { wait_code: 'SOMETHING_ELSE' } }))).toContain('"SOMETHING_ELSE" is not in the reason-code registry');
  });

  // a record with missing identity is a condition to reconcile: it is rejected with the missing field named
  it('a record without writer identity or sequence is rejected naming the missing fields', () => {
    const r = rec(); delete r.writer_id; delete r.sequence;
    const e = errs(r);
    expect(e).toContain('missing required field: writer_id');
    expect(e).toContain('missing required field: sequence');
  });

  // correlation ids are bounded opaque strings so provenance cannot carry payload bodies
  it('an over-long agent id is rejected and a bounded one is accepted', () => {
    expect(validateSemanticRecord(rec({ agent_id: 'agent-1', project_instance_id: 'p-1' })).ok).toBe(true);
    expect(errs(rec({ agent_id: 'x'.repeat(129) }))).toContain('agent_id must be a non-empty string of at most 128 characters');
  });
});

describe('V5-19 observation versus evaluation and decision', () => {
  // V5-19 #45 a raw observation is a fact; a completion judgment needs a named evaluator and a confidence type
  it('an evaluation record without evaluator and confidence is rejected while a fact needs no origin', () => {
    expect(validateSemanticRecord(rec({ semantic_name: 'verification.completed' })).ok).toBe(true);
    const bad = errs(rec({ record_type: 'evaluation', semantic_name: 'verification.completed' }));
    expect(bad).toContain('record_type "evaluation" requires origin with evaluator and confidence');
    const partial = errs(rec({ record_type: 'evaluation', semantic_name: 'verification.completed', origin: { evaluator: 'vitest' } }));
    expect(partial).toMatch(/origin.confidence must be one of/);
    expect(validateSemanticRecord(rec({ record_type: 'evaluation', semantic_name: 'verification.completed', origin: { evaluator: 'vitest', confidence: 'EVALUATOR' } })).ok).toBe(true);
  });

  // a decision record must reference what it belongs to, unlike an advisory observation
  it('a decision without experiment provenance is rejected and with it is accepted', () => {
    expect(errs(rec({ record_type: 'decision', semantic_name: 'decision.made' }))).toContain('requires origin with experiment provenance');
    expect(validateSemanticRecord(rec({ record_type: 'decision', semantic_name: 'decision.made', origin: { experiment: 'exp-1' } })).ok).toBe(true);
  });

  // a derived conclusion keeps the source records it was derived from
  it('a derived record must list the source record refs it came from', () => {
    expect(errs(rec({ record_type: 'derived', origin: { derived_from: [] } }))).toContain('origin.derived_from must be a non-empty array');
    expect(validateSemanticRecord(rec({ record_type: 'derived', origin: { derived_from: ['r-1', 'r-2'] } })).ok).toBe(true);
  });
});

describe('V5-19 unknown is never zero', () => {
  // V5-19 #137 #228 an unknown resource is null, a zero labelled UNKNOWN is rejected
  it('resource value 0 with source UNKNOWN is rejected and null with UNKNOWN is accepted', () => {
    const base = { semantic_name: 'model.completed' };
    expect(errs(rec({ ...base, payload: { resource: { value: 0, source: 'UNKNOWN' } } }))).toContain('unknown is never 0');
    expect(validateSemanticRecord(rec({ ...base, payload: { resource: { value: null, source: 'UNKNOWN' } } })).ok).toBe(true);
    expect(validateSemanticRecord(rec({ ...base, payload: { resource: { value: 0, source: 'PROVIDER' } } })).ok).toBe(true);
  });

  // V5-19 #137 per-category usage: an unknown category stays null and a fake zero is rejected
  it('usage categories reject a zero that claims UNKNOWN', () => {
    const p = (v) => rec({ semantic_name: 'model.completed', payload: { usage_categories: { cache_read_tokens: { value: v, source: 'UNKNOWN' } } } });
    expect(validateSemanticRecord(p(null)).ok).toBe(true);
    expect(errs(p(0))).toContain('unknown is never 0');
  });

  // V5-19 #228 the recorder fills a missing model resource as UNKNOWN null instead of inventing a number
  it('the recorder stamps an unmeasured model resource as null UNKNOWN', async () => {
    const written = [];
    const r = createRecorder({ config: { observability: { stage: 'default' } }, writer: (x) => { written.push(x); return { ok: true }; } });
    expect(r.emit({ semantic_name: 'model.completed', payload: { operation: 'm' } })).toEqual({ status: 'accepted' });
    await r.flush();
    expect(written[0].payload.resource).toEqual({ value: null, source: 'UNKNOWN' });
  });

  // durations are always milliseconds: a unit string is malformed, not converted
  it('duration_ms rejects a unit string and a negative number', () => {
    expect(errs(rec({ payload: { duration_ms: '5s' } }))).toContain('unit is always milliseconds');
    expect(errs(rec({ payload: { duration_ms: -1 } }))).toContain('unit is always milliseconds');
    expect(validateSemanticRecord(rec({ payload: { duration_ms: 0 } })).ok).toBe(true);
  });
});

describe('V5-19 stream causality and duplicate delivery', () => {
  // a parent link without monotonic time is refused, wall time alone never orders records
  it('a parent span claim without monotonic_ns is rejected in stream context', () => {
    const ctx = { knownSpanIds: new Set(['s-1']) };
    expect(errs(rec({ parent_span_id: 's-1' }), ctx)).toContain('monotonic_ns is absent');
    expect(validateSemanticRecord(rec({ parent_span_id: 's-1', monotonic_ns: 10 }), ctx).ok).toBe(true);
  });

  // a parent span not observed in this trace is flagged as an orphan
  it('an orphan parent span is named', () => {
    expect(errs(rec({ parent_span_id: 's-missing', monotonic_ns: 1 }), { knownSpanIds: new Set(['s-1']) })).toContain('orphan parent_span_id: s-missing');
  });

  // duplicate delivery of the same writer sequence is detected, another writer with the same number is not
  it('a repeated boot writer sequence key is rejected while a different writer passes', () => {
    const seen = new Set(['boot-1|w-1|7']);
    expect(errs(rec({ sequence: 7 }), { seenSequences: seen })).toContain('duplicate sequence 7 for writer w-1 boot boot-1');
    expect(validateSemanticRecord(rec({ sequence: 7, writer_id: 'w-2' }), { seenSequences: seen }).ok).toBe(true);
  });
});

describe('V5-19 recorder failure semantics', () => {
  // V5-19 #164 a failing sink never throws into the caller: the record is dropped with a typed reason and counted
  it('a writer failure yields an error result with the reason and increments write_failures', async () => {
    const r = createRecorder({ config: { observability: { stage: 'default' } }, writer: () => ({ ok: false, reason: 'disk_full' }) });
    r.emit({ semantic_name: 'execution.completed', payload: { operation: 'x' } });
    const res = await r.flush();
    expect(res).toMatchObject({ status: 'error', reason: 'disk_full', dropped: 1 });
    expect(r.health()).toMatchObject({ write_failures: 1, dropped_write: 1, last_error: 'disk_full', queue_depth: 0 });
  });

  // V5-19 #164 the queue is bounded: overflow evicts the oldest record and counts it
  it('a full queue evicts the oldest record and reports queue-full', async () => {
    const written = [];
    const r = createRecorder({ queueSize: 2, config: { observability: { stage: 'default' } }, writer: (x) => { written.push(x.payload.operation); return { ok: true }; } });
    for (const op of ['a', 'b', 'c']) r.emit({ semantic_name: 'execution.completed', payload: { operation: op } });
    expect(r.health()).toMatchObject({ queue_depth: 2, dropped_oldest: 1 });
    await r.flush();
    expect(written).toEqual(['b', 'c']);
  });

  // with collection off nothing is recorded and the drop is counted, not silently claimed as written
  it('stage off drops with reason stage-off and nothing reaches the writer', async () => {
    let calls = 0;
    const r = createRecorder({ config: {}, writer: () => { calls += 1; return { ok: true }; } });
    expect(r.emit({ semantic_name: 'execution.completed', payload: {} })).toEqual({ status: 'dropped', reason: 'stage-off' });
    await r.flush();
    expect(calls).toBe(0);
    expect(r.health()).toMatchObject({ stage: 'off', dropped_stage_off: 1, written: 0 });
  });

  // V5-19 #157 validation and redaction happen before the sink: invalid records never reach it, content keys are stripped first
  it('an invalid record is dropped before reaching the sink and a valid one is redacted before the write', async () => {
    const written = [];
    const r = createRecorder({ config: { observability: { stage: 'default' } }, writer: (x) => { written.push(x); return { ok: true }; } });
    expect(r.emit({ semantic_name: 'not.registered', payload: {} })).toEqual({ status: 'dropped', reason: 'invalid' });
    expect(r.emit({ semantic_name: 'tool.completed', payload: { operation: 'Bash', prompt: 'private words here' } })).toEqual({ status: 'accepted' });
    await r.flush();
    expect(written).toHaveLength(1);
    expect(JSON.stringify(written[0])).not.toContain('private words here');
    expect(r.health().dropped_invalid).toBe(1);
  });
});
