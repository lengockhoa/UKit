// Memory v2 record schema — SPEC §2.
// Schema constants, validation, normalization, creation, usability check.

import crypto from 'node:crypto';

export const RECORD_TYPES = Object.freeze([
  'project_rule',
  'derived_fact',
  'episode',
  'procedure',
  'observation',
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

export const SCHEMA_VERSION_RECORD = 2;

export const RECORD_TRUST_TIERS = Object.freeze([
  'verified',
  'legacy-unverified',
  'candidate',
  'observation',
]);

export const RECORD_REASONS = Object.freeze([
  'manual',
  'migration',
  'promotion',
  'superseded',
  'expired',
  'purged',
  'review',
  'unknown-status',
  'forgotten',
]);

export const EVIDENCE_KINDS = Object.freeze([
  'file',
  'command',
  'ledger',
  'manual',
  'import',
]);

export const MAX_EVIDENCE = 8;
export const MAX_LOCATOR = 512;

// Record ids: `mem_<12 hex>` (random, createRecord default) or
// `v1-<40 hex sha1>` (deterministic migration ids — SPEC §5 FR-001).
const MEM_ID_RE = /^mem_[0-9a-f]{12}$/;
const V1_ID_RE = /^v1-[0-9a-f]{40}$/;
const RECORD_ID_RE = /^(mem_[0-9a-f]{12}|v1-[0-9a-f]{40})$/;

function newId() {
  return `mem_${crypto.randomBytes(6).toString('hex')}`;
}

// 3.5.4: an observation is a consolidated note backed by >= 2 distinct episodes.
// Structural check only (no store lookup); existence is validateObservation's job.
export const MIN_OBSERVATION_EVIDENCE = 2;
export function observationEvidenceErrors(record) {
  const ev = record?.meta?.evidence;
  if (!ev || typeof ev !== 'object' || Array.isArray(ev) || !Array.isArray(ev.episodes)) {
    return ['observation requires meta.evidence = { episodes: [ids], count }'];
  }
  const errors = [];
  const ids = ev.episodes;
  if (ids.some((id) => typeof id !== 'string' || !RECORD_ID_RE.test(id))) {
    errors.push('observation evidence episodes must be record ids');
  }
  const distinct = new Set(ids).size;
  if (distinct < MIN_OBSERVATION_EVIDENCE) {
    errors.push(`observation needs at least ${MIN_OBSERVATION_EVIDENCE} distinct evidence episodes`);
  }
  if (ev.count !== distinct) errors.push('observation evidence count must equal the distinct episode count');
  return errors;
}

// An id written in another format keeps resolving to the same record id on every read.
export function recordIdFor(rawId) {
  if (rawId == null || rawId === '') return newId();
  const id = String(rawId);
  return RECORD_ID_RE.test(id) ? id : `mem_${crypto.createHash('sha1').update(id).digest('hex').slice(0, 12)}`;
}

/**
 * validateRecord(record) → { ok: boolean, errors: string[] }
 */
export function validateRecord(record) {
  const errors = [];
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return { ok: false, errors: ['record is not an object'] };
  }
  if (typeof record.id !== 'string' || !RECORD_ID_RE.test(record.id)) {
    errors.push('id must match mem_<12 hex> | v1-<40 hex>');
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
  if (record.schema_version != null
      && (!Number.isInteger(record.schema_version) || record.schema_version < 1)) {
    errors.push('schema_version must be a positive integer');
  }
  if (record.evidence != null) {
    if (!Array.isArray(record.evidence) || record.evidence.length > MAX_EVIDENCE) {
      errors.push(`evidence must be an array of at most ${MAX_EVIDENCE} entries`);
    } else {
      for (const entry of record.evidence) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
          errors.push('evidence entry must be an object');
          continue;
        }
        if (!EVIDENCE_KINDS.includes(entry.kind)) {
          errors.push(`evidence.kind must be one of ${EVIDENCE_KINDS.join('|')}`);
        }
        if (typeof entry.locator !== 'string' || entry.locator.length === 0
            || entry.locator.length > MAX_LOCATOR) {
          errors.push(`evidence.locator must be a non-empty string <= ${MAX_LOCATOR} chars`);
        }
        if (typeof entry.observed_at !== 'number' || !Number.isFinite(entry.observed_at)) {
          errors.push('evidence.observed_at must be epoch ms');
        }
        if (entry.fingerprint != null && typeof entry.fingerprint !== 'string') {
          errors.push('evidence.fingerprint must be string | null');
        }
        if (!RECORD_TRUST_TIERS.includes(entry.trust_tier)) {
          errors.push(`evidence.trust_tier must be one of ${RECORD_TRUST_TIERS.join('|')}`);
        }
      }
    }
  }
  if (record.type === 'observation') errors.push(...observationEvidenceErrors(record));
  if (record.valid_from != null
      && (typeof record.valid_from !== 'number' || !Number.isFinite(record.valid_from))) {
    errors.push('valid_from must be epoch ms | null');
  }
  if (record.revision != null
      && (!Number.isInteger(record.revision) || record.revision < 1)) {
    errors.push('revision must be an integer >= 1');
  }
  if (record.supersedes != null) {
    if (!Array.isArray(record.supersedes)
        || record.supersedes.some((s) => typeof s !== 'string' || !RECORD_ID_RE.test(s))) {
      errors.push('supersedes must be an array of record ids');
    } else if (typeof record.id === 'string' && record.supersedes.includes(record.id)) {
      errors.push('supersedes must not contain own id');
    }
  }
  if (record.superseded_by != null
      && (typeof record.superseded_by !== 'string' || !RECORD_ID_RE.test(record.superseded_by))) {
    errors.push('superseded_by must be record id | null');
  }
  if (record.trust_tier != null && !RECORD_TRUST_TIERS.includes(record.trust_tier)) {
    errors.push(`trust_tier must be one of ${RECORD_TRUST_TIERS.join('|')}`);
  }
  if (record.reason != null && !RECORD_REASONS.includes(record.reason)) {
    errors.push(`reason must be one of ${RECORD_REASONS.join('|')}`);
  }
  return { ok: errors.length === 0, errors };
}

/**
 * createRecord(input) → record — validates + fills defaults. Throws on invalid input.
 */
export function createRecord({
  id = null,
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
  evidence = [],
  validFrom = null,
  revision = 1,
  supersedes = [],
  supersededBy = null,
  trustTier = 'verified',
  reason = 'manual',
} = {}) {
  const record = {
    id: id != null ? id : newId(),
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
    schema_version: SCHEMA_VERSION_RECORD,
    evidence,
    valid_from: validFrom,
    revision,
    supersedes,
    superseded_by: supersededBy,
    trust_tier: trustTier,
    reason,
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

  // Fail-safe: unknown status or a record-level schema_version newer than this
  // build must never coerce to 'active' — archive + flag for review instead.
  const meta = raw.meta && typeof raw.meta === 'object' && !Array.isArray(raw.meta)
    ? { ...raw.meta } : {};
  let status = raw.status == null
    ? 'active'
    : (RECORD_STATUSES.includes(raw.status) ? raw.status : null);
  let reason = RECORD_REASONS.includes(raw.reason) ? raw.reason : 'manual';
  if (status == null) {
    status = 'archived';
    reason = 'unknown-status';
    meta.unknown_status = String(raw.status).slice(0, 64);
  } else if (typeof raw.schema_version === 'number'
      && Number.isInteger(raw.schema_version)
      && raw.schema_version > SCHEMA_VERSION_RECORD) {
    status = 'archived';
    reason = 'unknown-status';
    meta.unknown_status = `schema_version:${raw.schema_version}`.slice(0, 64);
  }

  let confidence = typeof raw.confidence === 'number' && !Number.isNaN(raw.confidence)
    ? raw.confidence : 1.0;
  confidence = Math.min(1, Math.max(0, confidence));

  const createdAt = typeof raw.created_at === 'number' && Number.isFinite(raw.created_at)
    ? raw.created_at : Date.now();
  const validUntil = typeof raw.valid_until === 'number' && Number.isFinite(raw.valid_until)
    ? raw.valid_until : null;

  const record = {
    id: recordIdFor(raw.id),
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
    meta,
    schema_version: SCHEMA_VERSION_RECORD,
    evidence: raw.evidence != null ? raw.evidence : [],
    valid_from: raw.valid_from != null ? raw.valid_from : null,
    revision: raw.revision != null ? raw.revision : 1,
    supersedes: raw.supersedes != null ? raw.supersedes : [],
    superseded_by: raw.superseded_by != null ? raw.superseded_by : null,
    trust_tier: raw.trust_tier != null ? raw.trust_tier : 'verified',
    reason,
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
  // Not yet in force: a record whose validity window has not opened is not usable.
  if (typeof record.valid_from === 'number' && record.valid_from > now) return false;
  return true;
}
