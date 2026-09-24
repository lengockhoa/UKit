/**
 * sanitizeForSupport.js (TASK-004, SPEC §5 DF-FR06 / §8)
 *
 * Independent second boundary in front of the user-facing support view.
 * Unlike sanitizeObserved it does not repair content — it REJECTS:
 * unknown envelope fields, non-allowlisted payload fields (default-deny,
 * applied recursively), any residual forbidden content, oversize values,
 * and records that were never stamped by the observed gate.
 *
 * Signature: sanitizeForSupport(record, options?)
 *   → { ok: true, record } | { ok: false, reason }
 * `reason` is a static code — it never echoes matched content.
 */

import { scanText } from '../../sensitiveValueScanner.js';
import {
  ALLOWED_FIELDS,
  ALLOWED_SUPPORT_PAYLOAD_FIELDS,
  REDACTION_VERSION,
  MAX_SUPPORT_RECORD_BYTES,
  MAX_SUPPORT_STRING_CHARS,
  MAX_OBJECT_KEYS,
  MAX_ARRAY_ITEMS,
  MAX_DEPTH,
} from './allowlist.js';
import { containsForbiddenContent } from './redaction.js';

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Recursive support-side check. Returns a static rejection reason or null.
 * Every object level — payload root included — is held to
 * ALLOWED_SUPPORT_PAYLOAD_FIELDS: the support view carries codes, counts
 * and timings only, so an unrecognized key anywhere fails closed.
 */
function checkValue(value, ctx, depth) {
  if (value === null) return null;
  const t = typeof value;
  if (t === 'boolean') return null;
  if (t === 'number') return Number.isFinite(value) ? null : 'non_finite_number';
  if (t === 'string') {
    if (value.length > MAX_SUPPORT_STRING_CHARS) return 'support_string_too_long';
    if (containsForbiddenContent(value)) return 'forbidden_content';
    if (typeof ctx.scanner === 'function') {
      let hit = false;
      try {
        const res = ctx.scanner(value);
        hit = Boolean(res && res.hasSecret);
      } catch {
        hit = true;
      }
      if (hit) return 'scanner_flagged';
    }
    return null;
  }
  if (depth >= MAX_DEPTH) return 'depth_exceeded';
  if (Array.isArray(value)) {
    if (value.length > MAX_ARRAY_ITEMS) return 'array_too_large';
    for (const item of value) {
      const reason = checkValue(item, ctx, depth + 1);
      if (reason) return reason;
    }
    return null;
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (keys.length > MAX_OBJECT_KEYS) return 'object_too_large';
    for (const key of keys) {
      if (typeof key !== 'string' || key.length === 0 || key.length > 128) {
        return 'invalid_key';
      }
      if (containsForbiddenContent(key)) return 'forbidden_key';
      if (!ALLOWED_SUPPORT_PAYLOAD_FIELDS.has(key)) return 'payload_field_not_allowed';
      const reason = checkValue(value[key], ctx, depth + 1);
      if (reason) return reason;
    }
    return null;
  }
  return 'unsupported_value';
}

/**
 * @param {object} record a record expected to have passed sanitizeObserved
 * @param {{ scanner?: (text: string) => { hasSecret: boolean } }} [options]
 * @returns {{ ok: true, record: object } | { ok: false, reason: string }}
 */
export function sanitizeForSupport(record, options = {}) {
  try {
    if (!isPlainObject(record)) {
      return { ok: false, reason: 'record_not_object' };
    }
    const ctx = {
      scanner: typeof options.scanner === 'function' ? options.scanner : scanText,
    };

    // proof the record crossed the observed gate at the current ruleset
    if (record.redaction_version !== REDACTION_VERSION) {
      return { ok: false, reason: 'redaction_version_missing' };
    }

    for (const key of Object.keys(record)) {
      if (!ALLOWED_FIELDS.has(key)) return { ok: false, reason: 'envelope_field_not_allowed' };
    }

    if (!isPlainObject(record.payload)) {
      return { ok: false, reason: 'payload_not_object' };
    }
    const payloadReason = checkValue(record.payload, ctx, 0);
    if (payloadReason) return { ok: false, reason: payloadReason };

    // envelope scalar values get the same content check
    for (const [key, value] of Object.entries(record)) {
      if (key === 'payload') continue;
      const reason = checkValue(value, ctx, 0);
      if (reason) return { ok: false, reason };
    }

    let serialized;
    try {
      serialized = JSON.stringify(record);
    } catch {
      return { ok: false, reason: 'serialization_failed' };
    }
    if (serialized.length > MAX_SUPPORT_RECORD_BYTES) {
      return { ok: false, reason: 'support_record_too_large' };
    }
    return { ok: true, record };
  } catch {
    return { ok: false, reason: 'sanitizer_error' };
  }
}
