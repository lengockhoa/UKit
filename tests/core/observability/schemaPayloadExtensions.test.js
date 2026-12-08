import { describe, it, expect } from 'vitest';

import { SCHEMA_VERSION, USAGE_CATEGORIES_FIELD } from '../../../src/core/observability/schema/constants.js';
import { PAYLOAD_EXTENSIONS } from '../../../src/core/observability/schema/registry.js';
import { validateSemanticRecord } from '../../../src/core/observability/schema/validate.js';

function entry(overrides = {}) {
  return {
    definition: 'A semantic event.',
    unit: 'event',
    privacy_class: 'internal',
    retention_hint: 'retain',
    introduced_version: '1',
    deprecated: null,
    ...overrides,
  };
}

function baseRecord(overrides = {}) {
  return {
    record_type: 'fact',
    semantic_name: 'execution.started',
    schema_version: SCHEMA_VERSION,
    record_id: 'rec-compat-0001',
    trace_id: 'trace-compat-0001',
    span_id: 'span-compat-0001',
    parent_span_id: null,
    execution_id: 'exec-compat-0001',
    session_id: 'session-compat-0001',
    project_ref: 'project-compat-0001',
    boot_id: 'boot-compat-0001',
    writer_id: 'writer-compat-0001',
    sequence: 1,
    wall_time_utc: '2026-01-01T00:00:00.010Z',
    monotonic_ns: 10000000,
    importance: 'normal',
    privacy_class: 'internal',
    payload: { operation: 'task' },
    ...overrides,
  };
}

describe('schema v1.3 payload extensions — usage_categories (C98 FR-02)', () => {
  it('case 7 — PAYLOAD_EXTENSIONS is additive + frozen', () => {
    expect(Object.isFrozen(PAYLOAD_EXTENSIONS)).toBe(true);
    expect(Object.keys(PAYLOAD_EXTENSIONS)).toEqual(['model.completed', 'model.failed']);
    for (const name of Object.keys(PAYLOAD_EXTENSIONS)) {
      expect(Object.keys(PAYLOAD_EXTENSIONS[name])).toEqual([USAGE_CATEGORIES_FIELD]);
      expect(PAYLOAD_EXTENSIONS[name][USAGE_CATEGORIES_FIELD].introduced_version).toBe('1.3');
      expect(typeof PAYLOAD_EXTENSIONS[name][USAGE_CATEGORIES_FIELD].definition).toBe('string');
    }
    expect(SCHEMA_VERSION).toBe(1);
  });

  it('a v1 model.completed record without the field still validates (additive)', () => {
    const record = baseRecord({
      semantic_name: 'model.completed',
      payload: { operation: 'model.call', duration_ms: 42, resource: { value: 10, source: 'PROVIDER' } },
    });
    expect(validateSemanticRecord(record).ok).toBe(true);
  });
});

describe('schema v1.1 envelope fields (DF2-FR01)', () => {
  it('records carrying v1.1 envelope fields validate', () => {
    // A v1.1 record is still schema_version 1: the additive fields pass the
    // version gate untouched and validate under the current envelope.
    const v11 = baseRecord({
      semantic_name: 'memory.write',
      privacy_class: 'sensitive',
      agent_id: 'agent-claude-7',
      project_instance_id: 'proj-inst-3fa9',
      sampling: { policy_version: 'sampling-v1', rate: 0.5 },
      payload: { kind: 'memory-note', item_count: 2, ref: 'mem-01HX' },
    });
    const validation = validateSemanticRecord(v11);
    expect(validation.errors).toEqual([]);
    expect(validation.ok).toBe(true);
  });
});

describe('malformed stream records — no invented causality', () => {
  it('flags orphan parent, wrong duration unit and duplicate writer sequence without throwing', () => {
    const ctx = {
      knownSpanIds: new Set(['span-root']),
      seenSequences: new Set(['boot-compat-0001|writer-compat-0001|1']),
    };

    // Orphan parent: causality claim references a span never observed.
    const orphan = validateSemanticRecord(
      baseRecord({ record_id: 'rec-o', span_id: 'span-o', parent_span_id: 'span-never-seen', sequence: 2 }),
      ctx,
    );
    expect(orphan.ok).toBe(false);
    expect(orphan.errors.join(' ')).toMatch(/orphan parent_span_id/);

    // Wrong duration unit: duration_ms must be a finite number, never a unit string.
    const wrongUnit = validateSemanticRecord(
      baseRecord({ record_id: 'rec-u', span_id: 'span-u', sequence: 3, payload: { duration_ms: '150s' } }),
      ctx,
    );
    expect(wrongUnit.ok).toBe(false);
    expect(wrongUnit.errors.join(' ')).toMatch(/duration_ms/);

    // Duplicate (boot_id, writer_id, sequence) — same writer emitted twice.
    const dup = validateSemanticRecord(
      baseRecord({ record_id: 'rec-d', span_id: 'span-d' }),
      ctx,
    );
    expect(dup.ok).toBe(false);
    expect(dup.errors.join(' ')).toMatch(/duplicate sequence/);

    // None of the checks above threw or fabricated parent links.
    for (const r of [orphan, wrongUnit, dup]) {
      expect(Array.isArray(r.errors)).toBe(true);
    }
  });
});
