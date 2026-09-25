import { describe, it, expect } from 'vitest';
import {
  createRecord,
  validateRecord,
  normalizeRecord,
  RECORD_TRUST_TIERS,
  RECORD_REASONS,
  EVIDENCE_KINDS,
  SCHEMA_VERSION_RECORD,
  MAX_EVIDENCE,
  MAX_LOCATOR,
} from '../../src/core/memory/records.js';

function validRaw(overrides = {}) {
  return {
    id: 'mem_0123456789ab',
    type: 'episode',
    scope: 'session',
    text: 'did X',
    provenance: null,
    source_fingerprint: null,
    confidence: 0.9,
    created_by: 'tester',
    created_at: 1700000000000,
    valid_until: null,
    status: 'active',
    project_id: null,
    meta: {},
    ...overrides,
  };
}

const goodEvidence = [
  {
    kind: 'file',
    locator: 'src/core/memory/records.js',
    observed_at: 1700000000000,
    fingerprint: 'abc123',
    trust_tier: 'verified',
  },
];

describe('memory record schema extension (W2)', () => {
  it('exports schema constants', () => {
    expect(RECORD_TRUST_TIERS).toEqual(
      expect.arrayContaining(['verified', 'legacy-unverified', 'candidate', 'observation']),
    );
    expect(RECORD_REASONS).toEqual(
      expect.arrayContaining([
        'manual', 'migration', 'promotion', 'superseded',
        'expired', 'purged', 'review', 'unknown-status',
      ]),
    );
    expect(EVIDENCE_KINDS).toEqual(
      expect.arrayContaining(['file', 'command', 'ledger', 'manual', 'import']),
    );
    expect(SCHEMA_VERSION_RECORD).toBe(2);
    expect(MAX_EVIDENCE).toBe(8);
    expect(MAX_LOCATOR).toBe(512);
  });

  // Case 1 — happy: createRecord with evidence + lineage kwargs
  it('createRecord accepts evidence + lineage kwargs and validates', () => {
    const rec = createRecord({
      type: 'derived_fact',
      scope: 'repo',
      text: 'fact',
      createdBy: 'tester',
      evidence: goodEvidence,
      validFrom: 1700000000000,
      revision: 1,
      supersedes: ['mem_aaaaaaaaaaaa'],
      supersededBy: null,
      trustTier: 'verified',
      reason: 'manual',
    });
    expect(rec.evidence).toEqual(goodEvidence);
    expect(rec.valid_from).toBe(1700000000000);
    expect(rec.revision).toBe(1);
    expect(rec.supersedes).toEqual(['mem_aaaaaaaaaaaa']);
    expect(rec.superseded_by).toBeNull();
    expect(rec.trust_tier).toBe('verified');
    expect(rec.reason).toBe('manual');
    expect(rec.schema_version).toBe(SCHEMA_VERSION_RECORD);
    expect(validateRecord(rec).ok).toBe(true);
  });

  it('createRecord fills new-field defaults', () => {
    const rec = createRecord({ type: 'episode', scope: 'session', text: 'x', createdBy: 't' });
    expect(rec.evidence).toEqual([]);
    expect(rec.valid_from).toBeNull();
    expect(rec.revision).toBe(1);
    expect(rec.supersedes).toEqual([]);
    expect(rec.superseded_by).toBeNull();
    expect(rec.trust_tier).toBe('verified');
    expect(rec.reason).toBe('manual');
    expect(validateRecord(rec).ok).toBe(true);
  });

  // Case 2 — unknown status never becomes active
  it('normalizeRecord: unknown status → archived + meta.unknown_status + reason unknown-status', () => {
    const rec = normalizeRecord(validRaw({ status: 'pending-review' }));
    expect(rec).not.toBeNull();
    expect(rec.status).toBe('archived');
    expect(rec.status).not.toBe('active');
    expect(rec.meta.unknown_status).toBe('pending-review');
    expect(rec.reason).toBe('unknown-status');
  });

  it('normalizeRecord: schema_version > SCHEMA_VERSION_RECORD → same fail-safe', () => {
    const rec = normalizeRecord(validRaw({ schema_version: SCHEMA_VERSION_RECORD + 1 }));
    expect(rec).not.toBeNull();
    expect(rec.status).toBe('archived');
    expect(rec.reason).toBe('unknown-status');
    expect(typeof rec.meta.unknown_status).toBe('string');
    expect(rec.meta.unknown_status.length).toBeLessThanOrEqual(64);
  });

  // Case 3 — invalid evidence
  it('evidence entry without locator → validate error / normalize null', () => {
    const bad = [{ kind: 'file', observed_at: 1700000000000, trust_tier: 'verified' }];
    expect(validateRecord(validRaw({ evidence: bad })).ok).toBe(false);
    expect(normalizeRecord(validRaw({ evidence: bad }))).toBeNull();
  });

  it('evidence with >MAX_EVIDENCE entries → validate error / normalize null', () => {
    const bad = Array.from({ length: MAX_EVIDENCE + 1 }, () => ({ ...goodEvidence[0] }));
    expect(validateRecord(validRaw({ evidence: bad })).ok).toBe(false);
    expect(normalizeRecord(validRaw({ evidence: bad }))).toBeNull();
  });

  it('evidence locator >MAX_LOCATOR → validate error / normalize null', () => {
    const bad = [{ ...goodEvidence[0], locator: 'x'.repeat(MAX_LOCATOR + 1) }];
    expect(validateRecord(validRaw({ evidence: bad })).ok).toBe(false);
    expect(normalizeRecord(validRaw({ evidence: bad }))).toBeNull();
  });

  // Case 4 — self-supersede
  it('supersedes containing own id → validate error / normalize null', () => {
    const raw = validRaw({ supersedes: ['mem_0123456789ab'] });
    expect(validateRecord(raw).ok).toBe(false);
    expect(normalizeRecord(raw)).toBeNull();
  });

  // Case 5 — boundary fields
  it('valid_from non-number → validate error / normalize null', () => {
    const raw = validRaw({ valid_from: 'yesterday' });
    expect(validateRecord(raw).ok).toBe(false);
    expect(normalizeRecord(raw)).toBeNull();
  });

  it('revision 0 → validate error / normalize null', () => {
    const raw = validRaw({ revision: 0 });
    expect(validateRecord(raw).ok).toBe(false);
    expect(normalizeRecord(raw)).toBeNull();
  });

  it('superseded_by non-id string → validate error / normalize null', () => {
    const raw = validRaw({ superseded_by: 'not-a-mem-id' });
    expect(validateRecord(raw).ok).toBe(false);
    expect(normalizeRecord(raw)).toBeNull();
  });

  // Case 6 — roundtrip: old-shape record gets defaults, idempotent
  it('normalizeRecord applies defaults to old-shape records and is idempotent', () => {
    const first = normalizeRecord(validRaw());
    expect(first).not.toBeNull();
    expect(first.evidence).toEqual([]);
    expect(first.valid_from).toBeNull();
    expect(first.revision).toBe(1);
    expect(first.supersedes).toEqual([]);
    expect(first.superseded_by).toBeNull();
    expect(first.trust_tier).toBe('verified');
    expect(first.reason).toBe('manual');
    expect(first.schema_version).toBe(SCHEMA_VERSION_RECORD);
    const second = normalizeRecord(first);
    expect(second).toEqual(first);
  });
});
