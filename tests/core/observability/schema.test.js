import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SCHEMA_VERSION,
  ENVELOPE_FIELDS,
  REQUIRED_ENVELOPE_FIELDS,
  PRIVACY_CLASSES,
  IMPORTANCE_LEVELS,
  RECORD_TYPES,
  RESOURCE_SOURCES,
  CONFIDENCE_TYPES,
  USAGE_CATEGORY_KEYS,
  USAGE_CATEGORIES_FIELD,
} from '../../../src/core/observability/schema/constants.js';
import { SEMANTIC_REGISTRY, REASON_CODES } from '../../../src/core/observability/schema/registry.js';
import { validateSemanticRecord } from '../../../src/core/observability/schema/validate.js';
import { sanitizeObserved } from '../../../src/core/observability/privacy/sanitizeObserved.js';
import { replayCase } from '../../../src/core/observability/evaluation/replay.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const corpusPath = path.join(repoRoot, 'tests/fixtures/observability/corpus.json');
const envelopeSchemaPath = path.join(repoRoot, 'schemas/observability/v1/envelope.schema.json');
const goldenCasesPath = path.join(repoRoot, 'tests/fixtures/observability/golden/cases.json');
const reasonCodesSchemaPath = path.join(repoRoot, 'schemas/observability/v1/reason-codes.json');

function loadCorpus() {
  return JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
}

function baseRecord(overrides = {}) {
  return {
    record_type: 'fact',
    semantic_name: 'execution.started',
    schema_version: SCHEMA_VERSION,
    record_id: 'rec-test-0001',
    trace_id: 'trace-test-0001',
    span_id: 'span-test-0001',
    parent_span_id: null,
    execution_id: 'exec-test-0001',
    session_id: 'session-test-0001',
    project_ref: 'project-test-0001',
    boot_id: 'boot-test-0001',
    writer_id: 'writer-test-0001',
    sequence: 1,
    wall_time_utc: '2026-01-01T00:00:00.010Z',
    monotonic_ns: 10000000,
    importance: 'normal',
    privacy_class: 'internal',
    payload: { operation: 'task' },
    ...overrides,
  };
}

// Minimal structural check of the JSON-Schema mirror: required fields, const,
// enums and declared property types — enough to prove the mirror accepts the
// same records the JS validator accepts (no ajv dependency in this repo).
function jsonSchemaAccepts(schema, value) {
  if (schema.const !== undefined && value !== schema.const) return false;
  if (schema.enum && !schema.enum.includes(value)) return false;
  if (schema.type === 'object') {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    for (const field of schema.required || []) {
      if (!(field in value)) return false;
    }
    for (const [key, sub] of Object.entries(schema.properties || {})) {
      if (value[key] !== undefined && value[key] !== null && !jsonSchemaAccepts(sub, value[key])) {
        return false;
      }
    }
    return true;
  }
  if (schema.type === 'string') return typeof value === 'string';
  if (schema.type === 'integer') return Number.isInteger(value);
  if (schema.type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (schema.type === 'boolean') return typeof value === 'boolean';
  if (Array.isArray(schema.type)) return schema.type.some((t) => jsonSchemaAccepts({ ...schema, type: t }, value));
  return true;
}

describe('semantic schema validation', () => {
  it('validates every corpus record', () => {
    const corpus = loadCorpus();
    let count = 0;
    for (const trace of corpus.traces) {
      const ctx = { knownSpanIds: new Set(), seenSequences: new Set() };
      for (const record of trace.records) {
        const result = validateSemanticRecord(record, ctx);
        expect(result.errors, `record ${record.record_id}: ${result.errors.join('; ')}`).toEqual([]);
        expect(result.ok).toBe(true);
        ctx.knownSpanIds.add(record.span_id);
        ctx.seenSequences.add(`${record.boot_id}|${record.writer_id}|${record.sequence}`);
        count += 1;
      }
    }
    expect(count).toBeGreaterThan(0);
  });

  it('registry has no duplicate names and every entry is complete', () => {
    const names = Object.keys(SEMANTIC_REGISTRY);
    expect(new Set(names).size).toBe(names.length);
    for (const [name, entry] of Object.entries(SEMANTIC_REGISTRY)) {
      expect(entry.definition, `${name} missing definition`).toBeTruthy();
      expect(PRIVACY_CLASSES, `${name} privacy_class not in PRIVACY_CLASSES`).toContain(entry.privacy_class);
      expect(entry.retention_hint, `${name} missing retention_hint`).toBeTruthy();
      expect(entry.introduced_version, `${name} missing introduced_version`).toBeTruthy();
    }
    const codes = Object.keys(REASON_CODES);
    expect(new Set(codes).size).toBe(codes.length);
    for (const [code, entry] of Object.entries(REASON_CODES)) {
      expect(entry.definition, `${code} missing definition`).toBeTruthy();
      expect(entry.introduced_version, `${code} missing introduced_version`).toBeTruthy();
    }
    // SPEC §7 minimum registry must be fully present.
    for (const name of [
      'execution.started', 'execution.completed', 'execution.failed', 'execution.blocked',
      'tool.started', 'tool.completed', 'tool.failed',
      'model.started', 'model.completed', 'model.failed',
      'cache.hit', 'cache.miss',
      'verification.completed', 'context.item.injected', 'decision.made',
      'telemetry.dropped', 'telemetry.recovered', 'telemetry.redacted',
    ]) {
      expect(SEMANTIC_REGISTRY, `missing semantic name ${name}`).toHaveProperty(name);
    }
  });
  it('rejects unknown envelope fields but tolerates unknown payload fields', () => {
    // Payload is intentionally open (vocabulary lives in registry + reason
    // codes); an unknown PAYLOAD field is tolerated, never a free pass on
    // the envelope itself.
    const withVendorHint = baseRecord({ payload: { operation: 'task', vendor_hint: 'acme-telemetry' } });
    expect(validateSemanticRecord(withVendorHint).ok).toBe(true);

    // Unknown ENVELOPE field → hard reject: envelope fields are the frozen
    // contract surface, additions only arrive via schema-versioned releases.
    const bogus = validateSemanticRecord(baseRecord({ bogus_field: 'x' }));
    expect(bogus.ok).toBe(false);
    expect(bogus.errors.join(' ')).toMatch(/unknown envelope field/);

    const futureVersion = baseRecord({ schema_version: SCHEMA_VERSION + 1 });
    const result = validateSemanticRecord(futureVersion);
    expect(result.ok).toBe(false);
    expect(result.errors.join(' ')).toContain('unsupported schema version');
  });

  describe('schema v1.1 — additive envelope fields + new semantic names', () => {
    const NEW_NAMES = [
      'memory.write',
      'memory.retrieved',
      'retrieval.query',
      'outcome.observed',
      'anomaly.detected',
      'telemetry.crashed',
    ];

    // Metadata-only corpus payloads per SPEC §5 DF-FR08 / §7 — counts,
    // kinds, opaque refs, verdict, detector, evidence_refs; never content.
    const NEW_NAME_PAYLOADS = {
      'memory.write': { kind: 'memory-note', item_count: 3, ref: 'mem-01HX' },
      'memory.retrieved': { kind: 'memory-note', item_count: 2, ref: 'mem-01HX' },
      'retrieval.query': { kind: 'memory-search', item_count: 5, duration_ms: 12 },
      'outcome.observed': {
        trace_ref: 'trace-test-0001',
        verdict: 'accepted',
        kind: 'user-correction',
        source: 'ukit-feedback',
        evidence_refs: ['rec-test-0001'],
      },
      'anomaly.detected': {
        detector: 'duration-outlier',
        kind: 'duration-outlier',
        evidence_refs: ['rec-test-0001', 'rec-test-0002'],
        confidence: { type: 'STATISTICAL', value: 0.92 },
        cohort_key: 'cohort-7f3a',
      },
      'telemetry.crashed': { codes: ['uncaughtException'], digest: 'sha256:abc123' },
    };
    // memory.* records may quote memory metadata — floor is `sensitive`
    // (DF2-FR01); the other new names stay metadata-only at `internal`.
    const NEW_NAME_FLOORS = {
      'memory.write': 'sensitive',
      'memory.retrieved': 'sensitive',
      'retrieval.query': 'internal',
      'outcome.observed': 'internal',
      'anomaly.detected': 'internal',
      'telemetry.crashed': 'internal',
    };

    it('optional agent_id/project_instance_id/sampling validate and round-trip through sanitizeObserved', () => {
      const record = baseRecord({
        agent_id: 'agent-omp-001',
        project_instance_id: 'proj-inst-9f2c',
        sampling: { policy_version: 'sampling-v1', rate: 0.25 },
      });
      const validated = validateSemanticRecord(record);
      expect(validated.errors).toEqual([]);
      expect(validated.ok).toBe(true);

      const clean = sanitizeObserved(record);
      expect(clean.ok).toBe(true);
      expect(clean.record.agent_id).toBe('agent-omp-001');
      expect(clean.record.project_instance_id).toBe('proj-inst-9f2c');
      expect(clean.record.sampling).toEqual({ policy_version: 'sampling-v1', rate: 0.25 });

      // The persisted (sanitized) record must re-validate — the write gate
      // stamps redaction_version, which is a known additive field.
      const revalidated = validateSemanticRecord(clean.record);
      expect(revalidated.errors).toEqual([]);
      expect(revalidated.ok).toBe(true);
    });

    it('rejects malformed v1.1 field shapes', () => {
      for (const bad of [
        { agent_id: 42 },
        { agent_id: 'x'.repeat(129) },
        { project_instance_id: { id: 'x' } },
        { sampling: 'on' },
        { sampling: { policy_version: 7, rate: 0.5 } },
        { sampling: { policy_version: 'v1', rate: 'half' } },
        { sampling: { policy_version: 'v1', rate: -0.1 } },
        { sampling: { policy_version: 'v1', rate: 1.5 } },
      ]) {
        const result = validateSemanticRecord(baseRecord(bad));
        expect(result.ok, `expected reject for ${JSON.stringify(bad)}`).toBe(false);
      }
    });

    it('all six new semantic names validate well-formed payloads', () => {
      for (const name of NEW_NAMES) {
        const result = validateSemanticRecord(
          baseRecord({ semantic_name: name, privacy_class: NEW_NAME_FLOORS[name], payload: NEW_NAME_PAYLOADS[name] }),
        );
        expect(result.errors, `${name}: ${result.errors.join('; ')}`).toEqual([]);
        expect(result.ok).toBe(true);
      }
    });

    it('enforces the registry floor on memory.* names', () => {
      const below = validateSemanticRecord(
        baseRecord({ semantic_name: 'memory.write', privacy_class: 'internal', payload: NEW_NAME_PAYLOADS['memory.write'] }),
      );
      expect(below.ok).toBe(false);
      expect(below.errors.join(' ')).toMatch(/below the registry floor/);
    });

    it('records without the new optional fields still validate (backward compat)', () => {
      const c54 = baseRecord();
      expect(validateSemanticRecord(c54).ok).toBe(true);
      const clean = sanitizeObserved(c54);
      expect(clean.ok).toBe(true);
      expect(validateSemanticRecord(clean.record).ok).toBe(true);
    });

    it('every new registry entry is dated introduced_version 1.1 with complete metadata', () => {
      for (const name of NEW_NAMES) {
        const entry = SEMANTIC_REGISTRY[name];
        expect(entry, `${name} missing from registry`).toBeTruthy();
        expect(entry.introduced_version, `${name} not dated 1.1`).toBe('1.1');
        expect(entry.definition, `${name} missing definition`).toBeTruthy();
        expect(entry.unit, `${name} missing unit`).toBeTruthy();
        expect(PRIVACY_CLASSES).toContain(entry.privacy_class);
        expect(entry.retention_hint, `${name} missing retention_hint`).toBeTruthy();
        expect(entry.deprecated, `${name} deprecated must be null`).toBeNull();
      }
    });
  });


  it('rejects malformed identity and chronology without inventing causality', () => {
    // Duplicate (boot_id, writer_id, sequence) — sequence total-orders same writer/boot only.
    const ctx = {
      knownSpanIds: new Set(['span-test-0001']),
      seenSequences: new Set(['boot-test-0001|writer-test-0001|1']),
    };
    const dup = validateSemanticRecord(baseRecord({ record_id: 'rec-test-0002', span_id: 'span-test-0002' }), ctx);
    expect(dup.ok).toBe(false);
    expect(dup.errors.join(' ')).toMatch(/duplicate sequence/);

    // Orphan parent_span_id — parent never observed in this trace.
    const orphan = validateSemanticRecord(
      baseRecord({ record_id: 'rec-test-0003', span_id: 'span-test-0003', parent_span_id: 'span-never-seen', sequence: 2 }),
      { knownSpanIds: new Set(['span-test-0001']), seenSequences: new Set() },
    );
    expect(orphan.ok).toBe(false);
    expect(orphan.errors.join(' ')).toMatch(/orphan parent_span_id/);

    // Wall-time-only causality claim: parent link asserted without monotonic evidence.
    const wallOnly = validateSemanticRecord(
      baseRecord({ record_id: 'rec-test-0004', span_id: 'span-test-0004', parent_span_id: 'span-test-0001', sequence: 3, monotonic_ns: null }),
      { knownSpanIds: new Set(['span-test-0001']), seenSequences: new Set() },
    );
    expect(wallOnly.ok).toBe(false);
    expect(wallOnly.errors.join(' ')).toMatch(/monotonic/);
  });

  it('rejects null and empty records without throwing', () => {
    for (const bad of [null, undefined, {}, [], 'record', 42]) {
      const result = validateSemanticRecord(bad);
      expect(result.ok).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    }
  });

  it('distinguishes the four provenance layers via record_type + origin', () => {
    // fact: no origin required.
    expect(validateSemanticRecord(baseRecord()).ok).toBe(true);

    // derived: requires origin.derived_from.
    const derived = baseRecord({
      record_type: 'derived',
      semantic_name: 'verification.completed',
      origin: { derived_from: ['rec-test-0001'], producer: 'analytics/summary' },
    });
    expect(validateSemanticRecord(derived).ok).toBe(true);
    const derivedNoOrigin = validateSemanticRecord(baseRecord({ record_type: 'derived', semantic_name: 'verification.completed' }));
    expect(derivedNoOrigin.ok).toBe(false);
    expect(derivedNoOrigin.errors.join(' ')).toMatch(/origin/);

    // evaluation: requires origin.evaluator + typed confidence.
    const evaluation = baseRecord({
      record_type: 'evaluation',
      semantic_name: 'verification.completed',
      origin: { evaluator: 'scorecard/v1', confidence: 'STATISTICAL' },
    });
    expect(validateSemanticRecord(evaluation).ok).toBe(true);
    const evalBadConfidence = validateSemanticRecord(
      baseRecord({
        record_type: 'evaluation',
        semantic_name: 'verification.completed',
        origin: { evaluator: 'scorecard/v1', confidence: 'TRUST_ME' },
      }),
    );
    expect(evalBadConfidence.ok).toBe(false);
    expect(evalBadConfidence.errors.join(' ')).toMatch(/confidence/);

    // decision: requires origin.experiment.
    const decision = baseRecord({
      record_type: 'decision',
      semantic_name: 'decision.made',
      origin: { experiment: 'exp-0001', decision: 'keep-baseline' },
    });
    expect(validateSemanticRecord(decision).ok).toBe(true);
    const decisionNoOrigin = validateSemanticRecord(baseRecord({ record_type: 'decision', semantic_name: 'decision.made' }));
    expect(decisionNoOrigin.ok).toBe(false);
  });

  it('rejects malformed resource source and unregistered reason codes', () => {
    const badSource = validateSemanticRecord(
      baseRecord({ payload: { resource: { value: 10, source: 'GUESSED' } } }),
    );
    expect(badSource.ok).toBe(false);
    expect(badSource.errors.join(' ')).toMatch(/resource\.source/);

    const nullValueUnknown = validateSemanticRecord(
      baseRecord({ payload: { resource: { value: null, source: 'UNKNOWN' } } }),
    );
    expect(nullValueUnknown.ok).toBe(true);

    const badCode = validateSemanticRecord(baseRecord({ payload: { error_code: 'NOT_A_CODE' } }));
    expect(badCode.ok).toBe(false);
    expect(badCode.errors.join(' ')).toMatch(/error_code/);
  });

  it('enforces the registry privacy floor — raise ok, lower rejected', () => {
    // tool.started registry floor is 'sensitive': raising to 'private' is fine.
    const raised = validateSemanticRecord(
      baseRecord({ semantic_name: 'tool.started', privacy_class: 'private' }),
    );
    expect(raised.ok).toBe(true);

    // At-floor is fine.
    const atFloor = validateSemanticRecord(
      baseRecord({ semantic_name: 'tool.started', privacy_class: 'sensitive' }),
    );
    expect(atFloor.ok).toBe(true);

    // Below-floor is rejected — a record may restrict, never loosen scrutiny.
    for (const lowered of ['public', 'internal']) {
      const result = validateSemanticRecord(
        baseRecord({ semantic_name: 'tool.started', privacy_class: lowered }),
      );
      expect(result.ok).toBe(false);
      expect(result.errors.join(' ')).toMatch(/below the registry floor/);
    }

    // Unknown semantic names have no floor — class vocab check still applies.
    const unknown = validateSemanticRecord(
      baseRecord({ semantic_name: 'not.registered', privacy_class: 'public' }),
    );
    expect(unknown.ok).toBe(false);
    expect(unknown.errors.join(' ')).toMatch(/unknown semantic name/);
  });

  it('rejects non-ISO wall_time_utc strings that Date.parse would accept', () => {
    const result = validateSemanticRecord(baseRecord({ wall_time_utc: 'Jan 1, 2026' }));
    expect(result.ok).toBe(false);
    expect(result.errors.join(' ')).toMatch(/wall_time_utc/);
  });
});

describe('usage_categories (C98 FR-02)', () => {
  // Synthetic schema-contract fixtures: no production producer emits this
  // field yet — these pin the validator contract, not producer behavior.
  const allFiveProvider = () =>
    Object.fromEntries(USAGE_CATEGORY_KEYS.map((key) => [key, { value: 120, source: 'PROVIDER' }]));

  function modelRecord(payloadOverrides = {}, overrides = {}) {
    return baseRecord({
      semantic_name: 'model.completed',
      payload: { operation: 'model.call', duration_ms: 1200, ...payloadOverrides },
      ...overrides,
    });
  }

  it('exports frozen USAGE_CATEGORY_KEYS in FR-02 order plus USAGE_CATEGORIES_FIELD; SCHEMA_VERSION stays 1', () => {
    expect(USAGE_CATEGORY_KEYS).toEqual([
      'fresh_input_tokens',
      'cache_read_tokens',
      'cache_write_tokens',
      'output_tokens',
      'reasoning_tokens',
    ]);
    expect(Object.isFrozen(USAGE_CATEGORY_KEYS)).toBe(true);
    expect(USAGE_CATEGORIES_FIELD).toBe('usage_categories');
    expect(SCHEMA_VERSION).toBe(1);
  });

  it('case 1 — accepts model.completed|failed with all five PROVIDER categories', () => {
    for (const semantic_name of ['model.completed', 'model.failed']) {
      const result = validateSemanticRecord(modelRecord({ usage_categories: allFiveProvider() }, { semantic_name }));
      expect(result.errors, `${semantic_name}: ${result.errors.join('; ')}`).toEqual([]);
      expect(result.ok, semantic_name).toBe(true);
    }
  });

  it('case 2 — accepts partial categories: UNKNOWN null plus provider-reported 0', () => {
    const result = validateSemanticRecord(
      modelRecord({
        usage_categories: {
          output_tokens: { value: 0, source: 'PROVIDER' },
          fresh_input_tokens: { value: null, source: 'UNKNOWN' },
        },
      }),
    );
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('case 3 — rejects a numeric value with source UNKNOWN (unknown is never 0)', () => {
    const result = validateSemanticRecord(
      modelRecord({ usage_categories: { output_tokens: { value: 5, source: 'UNKNOWN' } } }),
    );
    expect(result.ok).toBe(false);
    const joined = result.errors.join(' ');
    expect(joined).toContain('output_tokens');
    expect(joined).toContain('UNKNOWN');
  });

  it('case 4 — rejects unknown category keys and names the offending key', () => {
    for (const key of ['total_tokens', 'token']) {
      const result = validateSemanticRecord(
        modelRecord({ usage_categories: { [key]: { value: 1, source: 'PROVIDER' } } }),
      );
      expect(result.ok, `key ${key} must reject`).toBe(false);
      expect(result.errors.join(' '), `key ${key} must be named`).toContain(`usage_categories.${key}`);
    }
  });

  it('case 5 — rejects negative, fractional, string and NaN values with PROVIDER source', () => {
    for (const value of [-1, 1.5, '7', Number.NaN]) {
      const result = validateSemanticRecord(
        modelRecord({ usage_categories: { output_tokens: { value, source: 'PROVIDER' } } }),
      );
      expect(result.ok, `value ${String(value)} must reject`).toBe(false);
    }
  });

  it('case 6 — rejects usage_categories on tool.completed with the semantic-gate message', () => {
    const result = validateSemanticRecord(
      modelRecord({ usage_categories: allFiveProvider() }, { semantic_name: 'tool.completed', privacy_class: 'sensitive' }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors).toContain('payload.usage_categories is only valid on model.completed|model.failed');
  });

  it('absent usage_categories leaves records validating exactly as before (additive)', () => {
    expect(validateSemanticRecord(modelRecord()).ok).toBe(true);
  });
});

describe('golden fixture round-trip', () => {
  const golden = JSON.parse(fs.readFileSync(goldenCasesPath, 'utf8'));

  it('every golden-* case round-trips validateSemanticRecord and honors declared expect', () => {
    for (const goldenCase of golden.cases) {
      for (const policyId of Object.keys(goldenCase.runs)) {
        const replay = replayCase(goldenCase, { policyId });
        expect(replay.ok, `${goldenCase.case_id}/${policyId}: ${replay.reason}`).toBe(true);

        const ctx = { knownSpanIds: new Set(), seenSequences: new Set() };
        const seenNames = new Set();
        const recordResults = replay.records.map((record) => {
          const result = validateSemanticRecord(record, ctx);
          ctx.knownSpanIds.add(record.span_id);
          ctx.seenSequences.add(`${record.boot_id}|${record.writer_id}|${record.sequence}`);
          seenNames.add(record.semantic_name);
          return { record, result };
        });

        if (goldenCase.expect.records_valid === false) {
          // Negative case: at least one record must fail semantic validation
          // (e.g. orphan parent span) and no check may throw.
          expect(
            recordResults.some(({ result }) => !result.ok),
            `${goldenCase.case_id}/${policyId} declared records_valid=false but every record passed`,
          ).toBe(true);
        } else {
          for (const { record, result } of recordResults) {
            expect(
              result.errors,
              `${goldenCase.case_id}/${policyId} record ${record.record_id}: ${result.errors.join('; ')}`,
            ).toEqual([]);
            expect(result.ok).toBe(true);
          }
        }

        // Declared expect.evidence names must appear among materialized records;
        // forbidden_mistakes must never appear. golden-negative-* cases are
        // detection ground truth (GAP-a): their expect blocks deliberately
        // violate these invariants so the evaluator must catch them — skip
        // the cleanliness assertions for them only.
        if (!goldenCase.case_id.startsWith('golden-negative-')) {
          for (const name of goldenCase.expect.evidence || []) {
            expect(seenNames, `${goldenCase.case_id}/${policyId} missing evidence ${name}`).toContain(name);
          }
          for (const name of goldenCase.expect.forbidden_mistakes || []) {
            expect(seenNames, `${goldenCase.case_id}/${policyId} hit forbidden ${name}`).not.toContain(name);
          }
        }
      }
    }
  });

  it('unknown host resource usage stays UNKNOWN with null value — never rendered as 0', () => {
    const unknownCase = golden.cases.find((c) => c.case_id === 'golden-gap-unknown-01');
    expect(unknownCase, 'golden-gap-unknown-01 fixture missing').toBeTruthy();
    const replay = replayCase(unknownCase, { policyId: 'baseline' });
    const resource = replay.records.find((r) => r.payload && r.payload.resource)?.payload.resource;
    expect(resource).toBeTruthy();
    expect(resource.source).toBe('UNKNOWN');
    expect(resource.value).toBeNull();
  });

  it('registry entries carry definition + unit + lifecycle metadata (G1-FR02)', () => {
    for (const [name, entry] of Object.entries(SEMANTIC_REGISTRY)) {
      expect(entry.unit, `${name} missing unit`).toBeTruthy();
      expect(entry, `${name} missing deprecated key`).toHaveProperty('deprecated');
      expect(entry.privacy_class, `${name} missing privacy_class`).toBeTruthy();
    }
    for (const [code, entry] of Object.entries(REASON_CODES)) {
      expect(entry, `${code} missing unit key`).toHaveProperty('unit');
      expect(entry, `${code} missing deprecated key`).toHaveProperty('deprecated');
    }
  });
});

describe('JSON schema mirrors', () => {
  it('envelope.schema.json accepts every corpus record and mirrors constants', () => {
    const schema = JSON.parse(fs.readFileSync(envelopeSchemaPath, 'utf8'));
    const corpus = loadCorpus();
    for (const trace of corpus.traces) {
      for (const record of trace.records) {
        expect(jsonSchemaAccepts(schema, record), `schema rejected ${record.record_id}`).toBe(true);
      }
    }
    // Mirror parity: enums/const in the JSON schema must equal the JS constants.
    expect(schema.properties.schema_version.const).toBe(SCHEMA_VERSION);
    expect(schema.properties.record_type.enum).toEqual([...RECORD_TYPES]);
    expect(schema.properties.importance.enum).toEqual([...IMPORTANCE_LEVELS]);
    expect(schema.properties.privacy_class.enum).toEqual([...PRIVACY_CLASSES]);
    expect(schema.properties.semantic_name.enum).toEqual(Object.keys(SEMANTIC_REGISTRY));
    for (const field of REQUIRED_ENVELOPE_FIELDS) {
      expect(schema.required).toContain(field);
      expect(ENVELOPE_FIELDS).toContain(field);
    }
  });

  it('reason-codes.json mirrors the reason-code registry', () => {
    const schema = JSON.parse(fs.readFileSync(reasonCodesSchemaPath, 'utf8'));
    expect(schema.enum).toEqual(Object.keys(REASON_CODES));
    for (const code of Object.keys(REASON_CODES)) {
      expect(jsonSchemaAccepts(schema, code)).toBe(true);
    }
    expect(jsonSchemaAccepts(schema, 'NOT_A_CODE')).toBe(false);
  });
});
