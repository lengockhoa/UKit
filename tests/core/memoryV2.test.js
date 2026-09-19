import { describe, it, expect } from 'vitest';
import {
  createRecord,
  validateRecord,
  normalizeRecord,
  isRecordUsable,
  RECORD_TYPES,
  RECORD_SCOPES,
  RECORD_STATUSES,
} from '../../src/core/memory/records.js';

describe('memory v2 records', () => {
  it('createRecord fills defaults (id mem_*, status active, created_at, confidence 1.0)', () => {
    const rec = createRecord({
      type: 'episode',
      scope: 'session',
      text: 'did X',
      provenance: 'legacy:session',
      createdBy: 'migration',
    });
    expect(rec.id).toMatch(/^mem_[0-9a-f]{12}$/);
    expect(rec.status).toBe('active');
    expect(typeof rec.created_at).toBe('number');
    expect(rec.confidence).toBe(1.0);
    expect(rec.valid_until).toBeNull();
    expect(rec.meta).toEqual({});
    expect(validateRecord(rec).ok).toBe(true);
  });

  it('createRecord rejects empty text / bad type / confidence >1', () => {
    expect(() => createRecord({ type: 'bogus', scope: 'repo', text: 'x', createdBy: 'user' })).toThrow();
    expect(() => createRecord({ type: 'episode', scope: 'repo', text: '', createdBy: 'user' })).toThrow();
    expect(() => createRecord({ type: 'episode', scope: 'repo', text: 'x', createdBy: 'user', confidence: 2 })).toThrow();
  });

  it('normalizeRecord on garbage returns null; on partial coerces', () => {
    expect(normalizeRecord(null)).toBeNull();
    expect(normalizeRecord('x')).toBeNull();
    expect(normalizeRecord(42)).toBeNull();
    expect(normalizeRecord({})).toBeNull();
    const rec = normalizeRecord({ type: 'episode', text: 'x' });
    expect(rec).not.toBeNull();
    expect(rec.type).toBe('episode');
    expect(rec.status).toBe('active');
    expect(rec.id).toMatch(/^mem_/);
    expect(validateRecord(rec).ok).toBe(true);
  });

  it('isRecordUsable false for stale/archived and past valid_until', () => {
    const base = createRecord({ type: 'episode', scope: 'session', text: 'x', createdBy: 'user' });
    expect(isRecordUsable(base)).toBe(true);
    expect(isRecordUsable({ ...base, status: 'stale' })).toBe(false);
    expect(isRecordUsable({ ...base, status: 'archived' })).toBe(false);
    expect(isRecordUsable({ ...base, status: 'contradicted' })).toBe(false);
    const now = Date.now();
    expect(isRecordUsable({ ...base, valid_until: now - 1 }, now)).toBe(false);
    expect(isRecordUsable({ ...base, valid_until: now + 1000 }, now)).toBe(true);
  });

  it('enums are frozen', () => {
    expect(Object.isFrozen(RECORD_TYPES)).toBe(true);
    expect(Object.isFrozen(RECORD_SCOPES)).toBe(true);
    expect(Object.isFrozen(RECORD_STATUSES)).toBe(true);
    expect(RECORD_TYPES).toContain('episode');
    expect(RECORD_SCOPES).toContain('session');
    expect(RECORD_STATUSES).toContain('active');
  });
});
