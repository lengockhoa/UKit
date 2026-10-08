import { describe, it, expect } from 'vitest';

import { SCHEMA_VERSION, USAGE_CATEGORIES_FIELD } from '../../../src/core/observability/schema/constants.js';
import { SEMANTIC_REGISTRY, REASON_CODES, PAYLOAD_EXTENSIONS } from '../../../src/core/observability/schema/registry.js';
import {
  checkRegistryCompatibility,
  checkReaderTolerance,
  validateEnvelopeSchemaVersion,
} from '../../../src/core/observability/schema/compatibility.js';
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

describe('checkRegistryCompatibility — registry lifecycle', () => {
  it('accepts additive optional entries and fields', () => {
    const prev = {
      'execution.started': entry(),
      TOOL_TIMEOUT: entry({ unit: null, retention_hint: undefined }),
    };
    const next = {
      'execution.started': entry(),
      TOOL_TIMEOUT: entry({ unit: null, retention_hint: undefined }),
      'execution.paused': entry({ definition: 'A new additive event.' }),
      NEW_REASON: entry({ unit: null, definition: 'A new additive reason code.' }),
    };
    expect(checkRegistryCompatibility(prev, next)).toEqual({ ok: true, violations: [] });

    // New optional metadata on an existing entry is additive, not a meaning change.
    const enriched = {
      'execution.started': entry({ retention_hint: 'aggregate' }),
      TOOL_TIMEOUT: entry({ unit: null, retention_hint: undefined }),
    };
    expect(checkRegistryCompatibility(prev, enriched).ok).toBe(true);
  });

  it('rejects in-place meaning change without a major bump', () => {
    const prev = { 'model.completed': entry({ unit: 'ms' }) };

    const redefined = { 'model.completed': entry({ unit: 'ms', definition: 'Different meaning.' }) };
    const result = checkRegistryCompatibility(prev, redefined);
    expect(result.ok).toBe(false);
    expect(result.violations).toContainEqual({ code: 'meaning_changed', key: 'model.completed' });

    const reunit = { 'model.completed': entry({ unit: 's' }) };
    expect(checkRegistryCompatibility(prev, reunit).violations)
      .toContainEqual({ code: 'meaning_changed', key: 'model.completed' });

    // Loosening the registry privacy floor in place is a meaning change.
    const loosened = { 'model.completed': entry({ unit: 'ms', privacy_class: 'public' }) };
    expect(checkRegistryCompatibility(prev, loosened).violations)
      .toContainEqual({ code: 'meaning_changed', key: 'model.completed' });
  });

  it('flags removed keys and resurrected deprecations', () => {
    const prev = {
      'cache.hit': entry(),
      'cache.stale': entry({ deprecated: '1' }),
    };
    const missing = checkRegistryCompatibility(prev, { 'cache.hit': entry() });
    expect(missing.ok).toBe(false);
    expect(missing.violations).toContainEqual({ code: 'removed', key: 'cache.stale' });

    const resurrected = checkRegistryCompatibility(prev, {
      'cache.hit': entry(),
      'cache.stale': entry({ deprecated: null }),
    });
    expect(resurrected.ok).toBe(false);
    expect(resurrected.violations).toContainEqual({ code: 'deprecated_resurrected', key: 'cache.stale' });
  });

  it('reports major_required when lifecycle versioning is rewritten in place', () => {
    const prev = { 'tool.failed': entry({ introduced_version: '1' }) };
    const redated = { 'tool.failed': entry({ introduced_version: '2' }) };
    const result = checkRegistryCompatibility(prev, redated);
    expect(result.ok).toBe(false);
    expect(result.violations).toContainEqual({ code: 'major_required', key: 'tool.failed' });
  });

  it('passes the frozen v1 registries against themselves', () => {
    expect(checkRegistryCompatibility(SEMANTIC_REGISTRY, SEMANTIC_REGISTRY)).toEqual({ ok: true, violations: [] });
    expect(checkRegistryCompatibility(REASON_CODES, REASON_CODES)).toEqual({ ok: true, violations: [] });
  });
});

describe('schema v1.3 payload extensions — usage_categories (C98 FR-02)', () => {
  it('case 7 — registry stays compatible and PAYLOAD_EXTENSIONS is additive + frozen', () => {
    const prev = structuredClone(SEMANTIC_REGISTRY);
    expect(checkRegistryCompatibility(prev, SEMANTIC_REGISTRY)).toEqual({ ok: true, violations: [] });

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

describe('validateEnvelopeSchemaVersion — version gate', () => {
  it('rejects an incompatible major but tolerates unknown optional fields', () => {
    const future = validateEnvelopeSchemaVersion(baseRecord({ schema_version: 99 }));
    expect(future.ok).toBe(false);
    expect(typeof future.reason).toBe('string');
    expect(future.reason).toContain('99');

    const older = validateEnvelopeSchemaVersion(baseRecord({ schema_version: 0 }));
    expect(older.ok).toBe(false);

    // Same major: the version gate itself tolerates unknown optional fields —
    // compatibility is judged ONLY on schema_version. The strict semantic
    // validator is the layer that rejects unknown ENVELOPE fields.
    const withVendorField = baseRecord({ vendor_extension: { acme: true } });
    expect(validateEnvelopeSchemaVersion(withVendorField)).toEqual({ ok: true });
    const semantic = validateSemanticRecord(withVendorField);
    expect(semantic.ok).toBe(false);
    expect(semantic.errors.join(' ')).toMatch(/unknown envelope field/);

    expect(validateEnvelopeSchemaVersion(baseRecord({ schema_version: '1' })).ok).toBe(false);
    expect(validateEnvelopeSchemaVersion(null).ok).toBe(false);
  });
});

describe('schema v1.1 reader tolerance (DF2-FR01)', () => {
  it('v1 readers accept records carrying v1.1 envelope fields', () => {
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
    expect(validateEnvelopeSchemaVersion(v11)).toEqual({ ok: true });
    const result = checkReaderTolerance(v11);
    expect(result.ok).toBe(true);
    expect(result.newerFields.sort()).toEqual(['agent_id', 'project_instance_id', 'sampling']);
    const validation = validateSemanticRecord(v11);
    expect(validation.errors).toEqual([]);
    expect(validation.ok).toBe(true);
  });

  it('v1 readers flag only fields newer than their known set', () => {
    const legacy = baseRecord();
    const result = checkReaderTolerance(legacy);
    expect(result.ok).toBe(true);
    expect(result.newerFields).toEqual([]);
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
