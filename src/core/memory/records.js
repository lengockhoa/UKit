// Memory v2 record schema — SPEC §2.
// Schema constants, validation, normalization, creation, usability check.

import crypto from 'node:crypto';

export const RECORD_TYPES = Object.freeze([
  'project_rule',
  'derived_fact',
  'episode',
  'procedure',
]);

export const RECORD_SCOPES = Object.freeze([
  'repo',
  'branch',
  'task',
  'session',
  'user',
]);

export const RECORD_STATUSES = Object.freeze([
  'active',
  'stale',
  'contradicted',
  'archived',
]);

function newId() {
  return `mem_${crypto.randomBytes(6).toString('hex')}`;
}

/**
 * validateRecord(record) → { ok: boolean, errors: string[] }
 */
export function validateRecord(record) {
  const errors = [];
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return { ok: false, errors: ['record is not an object'] };
  }
  if (typeof record.id !== 'string' || !/^mem_[0-9a-f]{12}$/.test(record.id)) {
    errors.push('id must match mem_<12 hex>');
  }
  if (!RECORD_TYPES.includes(record.type)) {
    errors.push(`type must be one of ${RECORD_TYPES.join('|')}`);
  }
  if (!RECORD_SCOPES.includes(record.scope)) {
    errors.push(`scope must be one of ${RECORD_SCOPES.join('|')}`);
  }
  if (typeof record.text !== 'string' || record.text.length === 0) {
    errors.push('text must be a non-empty string');
  }
  if (record.provenance != null && typeof record.provenance !== 'string') {
    errors.push('provenance must be a string');
  }
  if (record.source_fingerprint != null && typeof record.source_fingerprint !== 'string') {
    errors.push('source_fingerprint must be string | null');
  }
  if (typeof record.confidence !== 'number' || Number.isNaN(record.confidence)
      || record.confidence < 0 || record.confidence > 1) {
    errors.push('confidence must be a number 0..1');
  }
  if (typeof record.created_by !== 'string' || record.created_by.length === 0) {
    errors.push('created_by must be a non-empty string');
  }
  if (typeof record.created_at !== 'number' || !Number.isFinite(record.created_at)) {
    errors.push('created_at must be epoch ms');
  }
  if (record.valid_until != null
      && (typeof record.valid_until !== 'number' || !Number.isFinite(record.valid_until))) {
    errors.push('valid_until must be epoch ms | null');
  }
  if (!RECORD_STATUSES.includes(record.status)) {
    errors.push(`status must be one of ${RECORD_STATUSES.join('|')}`);
  }
  if (record.project_id != null && typeof record.project_id !== 'string') {
    errors.push('project_id must be string | null');
  }
  if (record.meta == null || typeof record.meta !== 'object' || Array.isArray(record.meta)) {
    errors.push('meta must be an object');
  }
  return { ok: errors.length === 0, errors };
}

/**
 * createRecord(input) → record — validates + fills defaults. Throws on invalid input.
 */
export function createRecord({
  type,
  scope,
  text,
  provenance = null,
  sourceFingerprint = null,
  confidence = 1.0,
  createdBy,
  projectId = null,
  validUntil = null,
  meta = {},
} = {}) {
  const record = {
    id: newId(),
    type,
    scope,
    text,
    provenance,
    source_fingerprint: sourceFingerprint,
    confidence,
    created_by: createdBy,
    created_at: Date.now(),
    valid_until: validUntil,
    status: 'active',
    project_id: projectId,
    meta,
  };
  const { ok, errors } = validateRecord(record);
  if (!ok) {
    throw new Error(`createRecord: invalid record — ${errors.join('; ')}`);
  }
  return record;
}

/**
 * normalizeRecord(raw) → record | null — best-effort coerce; null when unrecoverable.
 */
export function normalizeRecord(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const type = RECORD_TYPES.includes(raw.type) ? raw.type : null;
  const text = typeof raw.text === 'string' && raw.text.length > 0 ? raw.text : null;
  if (!type || !text) return null;

  const scope = RECORD_SCOPES.includes(raw.scope) ? raw.scope : 'repo';
  const status = RECORD_STATUSES.includes(raw.status) ? raw.status : 'active';

  let confidence = typeof raw.confidence === 'number' && !Number.isNaN(raw.confidence)
    ? raw.confidence : 1.0;
  confidence = Math.min(1, Math.max(0, confidence));

  const createdAt = typeof raw.created_at === 'number' && Number.isFinite(raw.created_at)
    ? raw.created_at : Date.now();
  const validUntil = typeof raw.valid_until === 'number' && Number.isFinite(raw.valid_until)
    ? raw.valid_until : null;

  const record = {
    id: typeof raw.id === 'string' && /^mem_[0-9a-f]{12}$/.test(raw.id) ? raw.id : newId(),
    type,
    scope,
    text,
    provenance: typeof raw.provenance === 'string' ? raw.provenance : null,
    source_fingerprint: typeof raw.source_fingerprint === 'string' ? raw.source_fingerprint : null,
    confidence,
    created_by: typeof raw.created_by === 'string' && raw.created_by.length > 0
      ? raw.created_by : 'system',
    created_at: createdAt,
    valid_until: validUntil,
    status,
    project_id: typeof raw.project_id === 'string' ? raw.project_id : null,
    meta: raw.meta && typeof raw.meta === 'object' && !Array.isArray(raw.meta) ? raw.meta : {},
  };

  const { ok } = validateRecord(record);
  return ok ? record : null;
}

/**
 * isRecordUsable(record, now = Date.now()) → boolean
 */
export function isRecordUsable(record, now = Date.now()) {
  if (!record || typeof record !== 'object') return false;
  if (record.status !== 'active') return false;
  if (record.valid_until != null && record.valid_until <= now) return false;
  return true;
}
