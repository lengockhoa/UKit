/**
 * statePacket.js (TASK-002 / M07)
 *
 * C13 decision state packet (docs/pstack/UNIC_DECISION_SPEC.md §6): a compact,
 * deterministic serialization of approved features — never raw conversation
 * text. The sensitive-value gate runs BEFORE serialization/transport; a
 * positive detection yields `blocked-sensitive`, never a redacted-after-send.
 */

import {
  scanText,
  isSensitiveDataGateEnabled,
  loadSensitiveAllowlist,
} from '../core/sensitiveValueScanner.js';

// Whitelisted C13 fields (UNIC_DECISION_SPEC §6). Anything else — prompts,
// source excerpts, diffs, command payloads, paths, secrets — is dropped.
const ALLOWED_FIELDS = new Set([
  'stateVersion',
  'taskClass',
  'intentSignals',
  'targetClass',
  'execution',
  'riskSignals',
  'evidenceCodes',
  'capabilityAvailability',
  'candidateLabels',
  'constraints',
  'priorDecisionRefs',
  'summary',
]);

const MAX_CODE_LENGTH = 64;
const MAX_SUMMARY_LENGTH = 280;
const MAX_ARRAY_ITEMS = 24;

function sanitizeValue(value, key) {
  if (typeof value === 'string') {
    const max = key === 'summary' ? MAX_SUMMARY_LENGTH : MAX_CODE_LENGTH;
    if (value.length <= max) return value;
    // Never end on a lone high surrogate (cut inside an emoji).
    const end = /[\ud800-\udbff]/.test(value[max - 1] ?? '') && /[\udc00-\udfff]/.test(value[max] ?? '') ? max - 1 : max;
    return value.slice(0, end);
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    const items = value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((v) => sanitizeValue(v, key))
      .filter((v) => v !== undefined);
    return items;
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      // '__proto__' assignment would mutate out's prototype instead of storing
      // the key — silently dropping the value and polluting the packet shape.
      if (k === '__proto__') continue;
      const clean = sanitizeValue(v, k);
      if (clean !== undefined) out[k] = clean;
    }
    return out;
  }
  return undefined;
}

/**
 * Build a C13 state packet from approved fields. Unknown fields are dropped;
 * values are bounded to short stable codes.
 *
 * @param {object} fields
 * @returns {object} packet with stateVersion:1
 */
export function buildStatePacket(fields = {}) {
  const packet = { stateVersion: 1 };
  if (!fields || typeof fields !== 'object') return packet;
  for (const [key, value] of Object.entries(fields)) {
    if (!ALLOWED_FIELDS.has(key) || key === 'stateVersion') continue;
    const clean = sanitizeValue(value, key);
    if (clean !== undefined) packet[key] = clean;
  }
  return packet;
}

// Sorted-key serialization — identical logical packets produce identical bytes
// (state fingerprints depend on it).
function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
    .join(',')}}`;
}

/**
 * Serialize a packet deterministically.
 * @param {object|string} packet
 * @returns {string}
 */
export function serializeStatePacket(packet) {
  return typeof packet === 'string' ? packet : stableStringify(packet);
}

/**
 * Deterministic token estimator: a ~4-chars/token heuristic with a
 * conservative byte backstop (ceil(bytes/3)) that dominates for dense ASCII —
 * the safe direction is overestimation (UNIC_DECISION_SPEC §6).
 *
 * @param {object|string} packet packet or serialized text
 * @returns {number} estimated token count
 */
export function estimateTokens(packet) {
  const text = serializeStatePacket(packet);
  const chars = text.length;
  const bytes = Buffer.byteLength(text, 'utf8');
  return Math.max(Math.ceil(chars / 4), Math.ceil(bytes / 3));
}

const DEFAULT_LIMITS = { multilingual: 1024, english: 512 };

/**
 * Assert the packet fits the token budget for its language class.
 * 'english' → 512; 'multilingual'/'unknown' → 1024 (config-overridable).
 * Throws an Error with code 'state-too-large' — never silently truncates.
 *
 * @param {object|string} packet
 * @param {'english'|'multilingual'|'unknown'} languageClass
 * @param {{multilingual?: number, english?: number}} [limits]
 * @returns {number} the estimated token count
 */
export function assertStateBudget(packet, languageClass, limits = DEFAULT_LIMITS) {
  const budget =
    languageClass === 'english'
      ? (limits?.english ?? DEFAULT_LIMITS.english)
      : (limits?.multilingual ?? DEFAULT_LIMITS.multilingual);
  const tokens = estimateTokens(packet);
  if (tokens > budget) {
    const err = new Error(`state-too-large: ${tokens} tokens exceeds ${budget}`);
    err.code = 'state-too-large';
    throw err;
  }
  return tokens;
}

/**
 * Run the sensitive-value gate over the serialized packet. Fail-closed: any
 * positive detection returns `blocked-sensitive` with labels only — the secret
 * value is never carried in the result.
 *
 * @param {object|string} packet
 * @param {{config?: object}} [options] runtime config (gate toggle + allowlist)
 * @returns {{status:'ok', serialized:string, tokens:number}
 *         | {status:'blocked-sensitive', labels:string[]}}
 */
export function redactStatePacket(packet, { config } = {}) {
  const serialized = serializeStatePacket(packet);
  const scan = scanText(serialized, {
    gateEnabled: isSensitiveDataGateEnabled(config),
    allowlistHashes: loadSensitiveAllowlist(config),
  });
  if (scan.hasSecret) {
    return { status: 'blocked-sensitive', labels: scan.labels };
  }
  return { status: 'ok', serialized, tokens: estimateTokens(serialized) };
}
