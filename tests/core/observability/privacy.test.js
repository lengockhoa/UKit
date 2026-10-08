import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ALLOWED_FIELDS,
  REDACTION_VERSION,
  MAX_RECORD_BYTES,
  MAX_STRING_CHARS,
} from '../../../src/core/observability/privacy/allowlist.js';
import { sanitizeObserved } from '../../../src/core/observability/privacy/sanitizeObserved.js';
import { sanitizeForSupport } from '../../../src/core/observability/privacy/sanitizeForSupport.js';
import { USAGE_CATEGORY_KEYS } from '../../../src/core/observability/schema/constants.js';
import { SEMANTIC_REGISTRY } from '../../../src/core/observability/schema/registry.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const corpusPath = path.join(repoRoot, 'tests/fixtures/observability/leak-corpus.json');
const leakCorpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));

function baseRecord(payload = {}) {
  return {
    record_type: 'fact',
    semantic_name: 'execution.completed',
    schema_version: 1,
    record_id: 'rec-test-0001',
    trace_id: 'trace-test-0001',
    span_id: 'span-test-0001',
    execution_id: 'exec-test-0001',
    session_id: 'session-test-0001',
    project_ref: 'project-test-0001',
    boot_id: 'boot-test-0001',
    writer_id: 'writer-test-0001',
    sequence: 7,
    wall_time_utc: '2026-09-24T00:00:00.000Z',
    monotonic_ns: 123456789,
    importance: 'normal',
    privacy_class: 'internal',
    payload,
  };
}

function serializedBytes(record) {
  return Buffer.from(JSON.stringify(record), 'utf8');
}

function expectNoForbidden(record, forbidden) {
  const bytes = serializedBytes(record);
  for (const needle of forbidden) {
    expect(
      bytes.includes(needle),
      `forbidden string leaked: ${JSON.stringify(needle)}`,
    ).toBe(false);
  }
}

describe('privacy gate — sanitizeObserved', () => {
  it('allowlisted metadata passes with privacy_class + redaction_version stamped', () => {
    const record = baseRecord({
      operation: 'task',
      status: 'completed',
      exit_code: 0,
      duration_ms: 1234,
      attempt: 2,
      tool_name: 'bash',
      resource: { value: 512, source: 'PROVIDER' },
    });
    const result = sanitizeObserved(record);
    expect(result.ok).toBe(true);
    expect(result.record.privacy_class).toBe('internal');
    expect(result.record.redaction_version).toBe(REDACTION_VERSION);
    expect(result.record.payload.operation).toBe('task');
    expect(result.record.payload.duration_ms).toBe(1234);
    // no absolute path or raw body content anywhere in the output
    const bytes = serializedBytes(result.record);
    expect(bytes.includes('/Users/')).toBe(false);
    expect(bytes.includes('C:\\')).toBe(false);
  });

  it('does not mutate the input record', () => {
    const record = baseRecord({ operation: 'task', note: 'see /Users/khoa/x/y' });
    const snapshot = JSON.stringify(record);
    sanitizeObserved(record);
    expect(JSON.stringify(record)).toBe(snapshot);
  });

  it('stamps privacy_class when missing', () => {
    const record = baseRecord({ operation: 'task' });
    delete record.privacy_class;
    const result = sanitizeObserved(record);
    expect(result.ok).toBe(true);
    expect(result.record.privacy_class).toBeTruthy();
  });
});

describe('privacy gate — leak corpus neutralized', () => {
  const INJECTION_FIELDS = ['error', 'command', 'feedback', 'operation', 'custom_field'];

  for (const entry of leakCorpus.entries) {
    for (const field of INJECTION_FIELDS) {
      it(`${entry.id} injected into payload.${field} leaves zero forbidden bytes`, () => {
        const record = baseRecord({ [field]: entry.value });
        const result = sanitizeObserved(record);
        expect(result.ok).toBe(true);
        expectNoForbidden(result.record, entry.forbidden);
      });
    }
  }

  it('matched secret value is never echoed in a rejection reason', () => {
    const secret = 'sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
    const record = baseRecord({ operation: 'task' });
    record.payload = secret; // non-object payload → rejection while secret present
    const result = sanitizeObserved(record);
    expect(result.ok).toBe(false);
    expect(typeof result.reason).toBe('string');
    expect(result.reason.includes(secret)).toBe(false);
    expect(result.record).toBeUndefined();
  });

  it('denied free-form fields are dropped, not persisted', () => {
    const record = baseRecord({
      feedback: 'user said the secret is sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
      prompt: 'raw prompt text',
      stdout: 'raw output',
      operation: 'task',
    });
    const result = sanitizeObserved(record);
    expect(result.ok).toBe(true);
    expect(result.record.payload.feedback).toBeUndefined();
    expect(result.record.payload.prompt).toBeUndefined();
    expect(result.record.payload.stdout).toBeUndefined();
    expect(result.record.payload.operation).toBe('task');
  });
});

describe('privacy gate — sanitizeForSupport is stricter', () => {
  it('rejects a record carrying a non-allowlisted payload field (fail-closed)', () => {
    const record = baseRecord({ operation: 'task', internal_debug_blob: 'harmless' });
    const observed = sanitizeObserved(record);
    expect(observed.ok).toBe(true);
    // the unknown field survives the observed gate…
    expect(observed.record.payload.internal_debug_blob).toBe('harmless');
    // …but the independent support boundary rejects it
    const support = sanitizeForSupport(observed.record);
    expect(support.ok).toBe(false);
    expect(typeof support.reason).toBe('string');
  });

  it('rejects a raw record that never passed the observed gate', () => {
    const record = baseRecord({ operation: 'task' });
    const support = sanitizeForSupport(record);
    expect(support.ok).toBe(false);
  });

  it('rejects an unknown envelope field', () => {
    const record = { ...baseRecord({ operation: 'task' }), redaction_version: REDACTION_VERSION, extra_envelope: 'x' };
    const support = sanitizeForSupport(record);
    expect(support.ok).toBe(false);
  });

  it('rejects forbidden content even in an allowlisted field', () => {
    const record = {
      ...baseRecord({ operation: 'run /Users/khoa/secret-project/x' }),
      redaction_version: REDACTION_VERSION,
    };
    const support = sanitizeForSupport(record);
    expect(support.ok).toBe(false);
  });

  it('accepts a fully sanitized allowlisted record', () => {
    const record = baseRecord({
      operation: 'task',
      status: 'completed',
      duration_ms: 42,
      resource: { value: 100, source: 'ESTIMATED' },
    });
    const observed = sanitizeObserved(record);
    expect(observed.ok).toBe(true);
    const support = sanitizeForSupport(observed.record);
    expect(support.ok).toBe(true);
    expect(support.record.redaction_version).toBe(REDACTION_VERSION);
  });
});

describe('privacy gate — size caps and hostile payloads', () => {
  it('5MB payload is truncated; forged JSONL marker does not survive; no throw', () => {
    const marker = 'FORGED_TAIL_MARKER_zz99';
    const big = 'A'.repeat(5 * 1024 * 1024) + marker;
    const record = baseRecord({ note: big });
    let result;
    expect(() => {
      result = sanitizeObserved(record);
    }).not.toThrow();
    expect(result.ok).toBe(true);
    const bytes = serializedBytes(result.record);
    expect(bytes.includes(marker)).toBe(false);
    expect(bytes.length).toBeLessThanOrEqual(MAX_RECORD_BYTES);
    expect(result.record.payload.note.length).toBeLessThanOrEqual(MAX_STRING_CHARS);
  });

  it('multiline payload is neutralized — no forged JSONL-lookalike survives', () => {
    const forged = 'FORGED_MARKER_9f3d2c';
    const record = baseRecord({
      note: `line\n{"record_type":"fact","payload":{"forged":"${forged}"}}`,
    });
    const result = sanitizeObserved(record);
    expect(result.ok).toBe(true);
    const bytes = serializedBytes(result.record);
    expect(bytes.includes(forged)).toBe(false);
    // serialized output stays single-line per value: no raw newline survives
    expect(result.record.payload.note === undefined || !result.record.payload.note.includes('\n')).toBe(true);
  });

  it('circular payload does not throw and does not escape', () => {
    const record = baseRecord({ operation: 'task' });
    record.payload.self = record.payload;
    let result;
    expect(() => {
      result = sanitizeObserved(record);
    }).not.toThrow();
    expect(result.ok).toBe(true);
  });

  it('record exceeding the serialized cap is rejected', () => {
    const record = baseRecord({});
    // many small fields that individually pass but exceed the record cap
    for (let i = 0; i < 40; i += 1) {
      record.payload[`k${i}`] = 'v'.repeat(MAX_STRING_CHARS);
    }
    const result = sanitizeObserved(record);
    expect(result.ok).toBe(false);
    expect(result.reason).toBeTruthy();
  });
});

describe('privacy gate — scanner signal reuse stays scoped', () => {
  it('scanner hit forces redaction of the flagged value', () => {
    const flagAll = () => ({ hasSecret: true, allowed: false, labels: ['mock'] });
    const record = baseRecord({ operation: 'totally-benign-looking' });
    const result = sanitizeObserved(record, { scanner: flagAll });
    expect(result.ok).toBe(true);
    expect(result.record.payload.operation).not.toBe('totally-benign-looking');
  });

  it('absent/empty scanner never silently passes a deny-list violation', () => {
    const emptyScanner = () => ({ hasSecret: false, allowed: false, labels: [] });
    const record = baseRecord({ feedback: 'anything', operation: 'task' });
    for (const options of [{ scanner: emptyScanner }, { scanner: null }, {}]) {
      const result = sanitizeObserved(record, options);
      expect(result.ok).toBe(true);
      expect(result.record.payload.feedback).toBeUndefined();
    }
  });

  it('scanner throwing fails closed — value is redacted, not passed through', () => {
    const throwing = () => {
      throw new Error('scanner exploded');
    };
    const record = baseRecord({ operation: 'value-under-scan' });
    let result;
    expect(() => {
      result = sanitizeObserved(record, { scanner: throwing });
    }).not.toThrow();
    expect(result.ok).toBe(true);
    expect(result.record.payload.operation).not.toBe('value-under-scan');
  });
});

describe('privacy gate — serialized byte-scan proof (both gates)', () => {
  const INJECTION_FIELDS = ['error', 'command', 'operation', 'note'];

  for (const entry of leakCorpus.entries) {
    for (const field of INJECTION_FIELDS) {
      it(`${entry.id} in payload.${field}: both gates emit zero forbidden bytes`, () => {
        const observed = sanitizeObserved(baseRecord({ [field]: entry.value }));
        if (observed.ok === false) {
          // rejected outright counts as safe — but the reason must not echo
          for (const needle of entry.forbidden) {
            expect(String(observed.reason).includes(needle)).toBe(false);
          }
          return;
        }
        expectNoForbidden(observed.record, entry.forbidden);

        const support = sanitizeForSupport(observed.record);
        if (support.ok === false) {
          for (const needle of entry.forbidden) {
            expect(String(support.reason).includes(needle)).toBe(false);
          }
          return;
        }
        expectNoForbidden(support.record, entry.forbidden);
      });
    }
  }

  it('no rejection reason echoes any corpus forbidden substring', () => {
    for (const entry of leakCorpus.entries) {
      const observed = sanitizeObserved(baseRecord({ note: entry.value }));
      const support = sanitizeForSupport(baseRecord({ note: entry.value }));
      for (const result of [observed, support]) {
        if (result.ok !== false) continue;
        const reasonBytes = Buffer.from(JSON.stringify(result.reason), 'utf8');
        for (const needle of entry.forbidden) {
          expect(
            reasonBytes.includes(needle),
            `rejection reason echoed ${JSON.stringify(needle)}`,
          ).toBe(false);
        }
      }
    }
  });
});

describe('privacy gate — exports', () => {
  it('ALLOWED_FIELDS covers the DF-FR01 envelope plus redaction_version', () => {
    for (const field of [
      'record_type',
      'semantic_name',
      'schema_version',
      'record_id',
      'boot_id',
      'writer_id',
      'sequence',
      'wall_time_utc',
      'importance',
      'privacy_class',
      'payload',
      'redaction_version',
    ]) {
      expect(ALLOWED_FIELDS.has(field), `missing ${field}`).toBe(true);
    }
  });
});

// TASK-C98-003 (C98 FR-03/FR-04): usage_categories — typed per-category token
// provenance — must survive both privacy gates, and envelope.schema.json must
// mirror the closed key set. The deny list keeps holding around it.
describe('privacy gate — usage_categories (TASK-C98-003)', () => {
  function usageCategories() {
    return {
      fresh_input_tokens: { value: 1200, source: 'PROVIDER' },
      cache_read_tokens: { value: 300, source: 'PROVIDER' },
      cache_write_tokens: { value: null, source: 'UNKNOWN' },
      output_tokens: { value: 450, source: 'LOCAL_TOKENIZER' },
      reasoning_tokens: { value: 90, source: 'ESTIMATED' },
    };
  }

  function modelRecord(payload) {
    return {
      ...baseRecord(payload),
      semantic_name: 'model.completed',
      privacy_class: 'internal',
    };
  }

  it('case 1: sanitizeObserved keeps nested usage_categories and stamps df-redact-7', () => {
    const categories = usageCategories();
    const result = sanitizeObserved(modelRecord({ operation: 'model.call', usage_categories: categories }));
    expect(result.ok).toBe(true);
    expect(result.record.redaction_version).toBe('df-redact-7');
    expect(result.record.payload.usage_categories).toEqual(categories);
  });

  it('case 2: sanitizeForSupport accepts the same record with categories unchanged', () => {
    const categories = usageCategories();
    const observed = sanitizeObserved(modelRecord({ operation: 'model.call', usage_categories: categories }));
    expect(observed.ok).toBe(true);
    const support = sanitizeForSupport(observed.record);
    expect(support.ok).toBe(true);
    expect(support.record.payload.usage_categories).toEqual(categories);
  });

  it('case 3: deny list still holds — token/output keys dropped while categories kept', () => {
    const categories = usageCategories();
    const result = sanitizeObserved(
      modelRecord({ token: 5, output: 'x', Output: 'y', usage_categories: categories }),
    );
    expect(result.ok).toBe(true);
    expect(result.record.payload.token).toBeUndefined();
    expect(result.record.payload.output).toBeUndefined();
    expect(result.record.payload.Output).toBeUndefined();
    expect(result.record.payload.usage_categories).toEqual(categories);
  });

  it('case 6: envelope.schema.json mirrors the registry and the usage_categories key set', () => {
    const schemaPath = path.join(repoRoot, 'schemas/observability/v1/envelope.schema.json');
    const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
    expect(schema.properties.semantic_name.enum).toEqual(Object.keys(SEMANTIC_REGISTRY));
    const usage = schema.properties.payload.properties.usage_categories;
    expect(usage).toBeTruthy();
    expect(usage.type).toEqual(['object', 'null']);
    expect(usage.additionalProperties).toBe(false);
    expect(Object.keys(usage.properties).sort()).toEqual([...USAGE_CATEGORY_KEYS].sort());
    for (const key of USAGE_CATEGORY_KEYS) {
      expect(usage.properties[key].type).toBe('object');
      expect(usage.properties[key].properties.value).toEqual({ type: ['number', 'null'] });
      expect(usage.properties[key].properties.source).toEqual({
        type: 'string',
        enum: ['PROVIDER', 'LOCAL_TOKENIZER', 'ESTIMATED', 'UNKNOWN'],
      });
    }
  });
});
