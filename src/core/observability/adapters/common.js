// common.js (TASK-010, SPEC §5 DF-FR07/DF-FR08) — shared internals for the
// provenance adapters. Adapters are read-only importers: they join safe
// metadata from existing owners (route audit, exec-ledger, decision
// receipts, context items) into semantic records. Every emitted record
// passes validateSemanticRecord + sanitizeObserved before returning — a
// record that fails either gate is dropped, never emitted dirty.

import crypto from 'node:crypto';

import { SCHEMA_VERSION } from '../schema/constants.js';
import { SEMANTIC_REGISTRY } from '../schema/registry.js';
import { validateSemanticRecord } from '../schema/validate.js';
import { sanitizeObserved } from '../privacy/sanitizeObserved.js';

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function asString(value) {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function asStringArray(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((v) => typeof v === 'string' && v.length > 0).slice(0, 32);
}

export function asIsoTime(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof value === 'string') {
    const t = Date.parse(value);
    return Number.isNaN(t) ? null : new Date(t).toISOString();
  }
  return null;
}

/**
 * Per-adapt-call identity state. boot_id/writer_id/sequence give emitted
 * records a stable, total-ordered provenance within one adaptation run;
 * callers may inject fixed ids for deterministic tests/corpora.
 */
export function createAdapterContext({ writerId, bootId, clock } = {}) {
  return {
    boot_id: asString(bootId) ?? `boot-${crypto.randomUUID()}`,
    writer_id: asString(writerId) ?? `adapter-${crypto.randomUUID()}`,
    sequence: 0,
    now: typeof clock === 'function' ? clock : () => new Date().toISOString(),
  };
}

/**
 * Fill the envelope, validate, sanitize. Returns the sanitized record or
 * null — adapters emit only records that survive the canonical gate.
 */
export function emitRecord(ctx, record) {
  const out = { ...record };
  if (out.record_type === undefined || out.record_type === null) out.record_type = 'fact';
  if (out.schema_version === undefined || out.schema_version === null) {
    out.schema_version = SCHEMA_VERSION;
  }
  if (!asString(out.record_id)) out.record_id = `rec-${crypto.randomUUID()}`;
  out.boot_id = ctx.boot_id;
  out.writer_id = ctx.writer_id;
  out.sequence = ++ctx.sequence;
  if (!asIsoTime(out.wall_time_utc)) out.wall_time_utc = ctx.now();
  if (typeof out.importance !== 'string') out.importance = 'normal';
  if (typeof out.privacy_class !== 'string') {
    const entry = SEMANTIC_REGISTRY[out.semantic_name];
    out.privacy_class = entry ? entry.privacy_class : 'internal';
  }
  const validation = validateSemanticRecord(out);
  if (!validation.ok) return null;
  const clean = sanitizeObserved(out);
  return clean.ok ? clean.record : null;
}
