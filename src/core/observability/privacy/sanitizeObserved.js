/**
 * sanitizeObserved.js (TASK-004, SPEC §5 DF-FR06 / §8)
 *
 * Runtime canonical write gate. Runs BEFORE any persistent write: keeps
 * only allowlisted envelope fields, drops deny-listed free-form payload
 * fields, redacts secrets/paths/PII inside surviving values, enforces
 * size/depth caps, and stamps `privacy_class` + `redaction_version`.
 *
 * The allowlist is the boundary; sensitiveValueScanner.scanText is one
 * extra signal, never proof. A missing or broken scanner can never let a
 * deny-list violation or a redactable value through.
 *
 * Signature: sanitizeObserved(record, options?)
 *   → { ok: true, record } | { ok: false, reason }
 * `reason` is a static code — it never echoes matched content.
 */

import { scanText } from '../../sensitiveValueScanner.js';
import {
  ALLOWED_FIELDS,
  DENIED_PAYLOAD_FIELDS,
  REDACTION_VERSION,
  MAX_RECORD_BYTES,
  MAX_STRING_CHARS,
  MAX_OBJECT_KEYS,
  MAX_ARRAY_ITEMS,
  MAX_DEPTH,
} from './allowlist.js';
import { redactString } from './redaction.js';
import { PRIVACY_CLASSES } from '../schema/constants.js';
import { SEMANTIC_REGISTRY } from '../schema/registry.js';

const VALID_PRIVACY_CLASSES = new Set(PRIVACY_CLASSES);


function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeKey(key, ctx) {
  if (typeof key !== 'string' || key.length === 0 || key.length > 128) return null;
  const cleaned = redactString(key, { scanner: ctx.scanner, maxChars: 128 });
  // a key that needed redaction is itself unsafe — drop the entry
  if (cleaned !== key) return null;
  return key;
}

function sanitizeValue(value, ctx, depth) {
  if (value === null) return null;
  const t = typeof value;
  if (t === 'boolean') return value;
  if (t === 'number') return Number.isFinite(value) ? value : null;
  if (t === 'string') {
    return redactString(value, { scanner: ctx.scanner, maxChars: MAX_STRING_CHARS });
  }
  if (depth >= MAX_DEPTH) return undefined;
  if (Array.isArray(value)) {
    const out = [];
    for (const item of value.slice(0, MAX_ARRAY_ITEMS)) {
      const v = sanitizeValue(item, ctx, depth + 1);
      out.push(v === undefined ? null : v);
    }
    return out;
  }
  if (isPlainObject(value)) {
    const out = {};
    let kept = 0;
    for (const [k, v] of Object.entries(value)) {
      if (kept >= MAX_OBJECT_KEYS) break;
      // TASK-C91-015 (W3-OB1): denylist matching is case-insensitive —
      // 'Prompt'/'AUTHORIZATION' carry the same data as lowercase keys.
      if (DENIED_PAYLOAD_FIELDS.has(k.toLowerCase())) continue;
      const key = sanitizeKey(k, ctx);
      if (key === null) continue;
      const sv = sanitizeValue(v, ctx, depth + 1);
      if (sv === undefined) continue;
      out[key] = sv;
      kept += 1;
    }
    return out;
  }
  return undefined; // functions, symbols, bigint, class instances — dropped
}

/**
 * @param {object} record candidate observability record (not mutated)
 * @param {{ scanner?: (text: string) => { hasSecret: boolean } }} [options]
 *   scanner defaults to sensitiveValueScanner.scanText; injectable for
 *   tests. Pass-through of a broken/absent scanner is impossible by
 *   construction — deny-list and redaction rules run regardless.
 * @returns {{ ok: true, record: object } | { ok: false, reason: string }}
 */
export function sanitizeObserved(record, options = {}) {
  try {
    if (!isPlainObject(record)) {
      return { ok: false, reason: 'record_not_object' };
    }
    const ctx = {
      scanner: typeof options.scanner === 'function' ? options.scanner : scanText,
    };

    const out = {};
    for (const [key, value] of Object.entries(record)) {
      if (!ALLOWED_FIELDS.has(key)) continue;
      if (key === 'payload') continue; // handled below
      const sv = sanitizeValue(value, ctx, 0);
      if (sv !== undefined) out[key] = sv;
    }

    if (!isPlainObject(record.payload)) {
      return { ok: false, reason: 'payload_not_object' };
    }
    out.payload = sanitizeValue(record.payload, ctx, 0);

    if (!VALID_PRIVACY_CLASSES.has(out.privacy_class)) {
      // Missing/invalid class: stamp the registry floor for this semantic name
      // (never lower a valid class — records may restrict, never loosen).
      const entry = SEMANTIC_REGISTRY[out.semantic_name];
      out.privacy_class = entry ? entry.privacy_class : 'internal';
    }
    out.redaction_version = REDACTION_VERSION;

    let serialized;
    try {
      serialized = JSON.stringify(out);
    } catch {
      return { ok: false, reason: 'serialization_failed' };
    }
    if (serialized.length > MAX_RECORD_BYTES) {
      return { ok: false, reason: 'record_too_large' };
    }
    return { ok: true, record: out };
  } catch {
    return { ok: false, reason: 'sanitizer_error' };
  }
}
