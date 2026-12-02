/**
 * writeGuard.js (C58 TASK-002 — SPEC §5 FR-004/005/006, §14)
 *
 * Redact/reject engine shared by every memory write entry point.
 * - guardWritePayload: reject-mode for interactive/single writes.
 * - redactWritePayload: redact-mode for bulk lanes (migration/export) so a
 *   secret-bearing record is sanitized instead of silently dropped.
 *
 * Deep-scans payload.text, every string leaf of payload.meta, and
 * payload.evidence[*].locator / .fingerprint. Leak-safety contract: return
 * values carry labels only — never a matched value, excerpt, or hash.
 * Never throws; non-string/non-object input is a clean passthrough.
 */

import {
  scanText,
  redactText,
  isSensitiveDataGateEnabled,
  loadSensitiveAllowlist,
} from '../sensitiveValueScanner.js';
import { resolveMemoryStage } from './memoryFlags.js';
function* stringLeaves(value) {
  if (typeof value === 'string') {
    yield value;
  } else if (Array.isArray(value)) {
    for (const item of value) yield* stringLeaves(item);
  } else if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) yield* stringLeaves(value[key]);
  }
}

function* payloadStrings(payload) {
  if (typeof payload.text === 'string') yield payload.text;
  if (typeof payload.provenance === 'string') yield payload.provenance;
  if (payload.meta && typeof payload.meta === 'object') {
    yield* stringLeaves(payload.meta);
  }
  if (Array.isArray(payload.evidence)) {
    for (const ev of payload.evidence) {
      if (!ev || typeof ev !== 'object') continue;
      if (typeof ev.locator === 'string') yield ev.locator;
      if (typeof ev.fingerprint === 'string') yield ev.fingerprint;
    }
  }
}

function scanOptions(config) {
  return {
    allowlistHashes: loadSensitiveAllowlist(config),
    gateEnabled: isSensitiveDataGateEnabled(config),
  };
}

/**
 * Reject-mode gate: returns {ok:true} when the payload carries no
 * high-confidence secret values, else {ok:false, reason:'secret-detected',
 * labels}. Gate off or non-object input → {ok:true}.
 */
export function guardWritePayload(payload, { config, projectId } = {}) {
  try {
    if (!payload || typeof payload !== 'object') return { ok: true };
    // M06 rollout flag (SPEC §5 FR-003): writer stage 'off' denies the write
    // at the guard too — defense-in-depth behind mutateMemory's own consult.
    // Only consulted when a memoryV2 block exists; absent config (user lane,
    // legacy callers) keeps the guard purely a secret gate.
    if (config?.memoryV2 && typeof config.memoryV2 === 'object'
      && resolveMemoryStage(config, 'writer', { projectId }) === 'off') {
      return { ok: false, reason: 'writer-disabled' };
    }
    const opts = scanOptions(config);
    const labels = new Set();
    for (const text of payloadStrings(payload)) {
      const res = scanText(text, opts);
      for (const label of res.labels) labels.add(label);
    }
    if (labels.size === 0) return { ok: true };
    return { ok: false, reason: 'secret-detected', labels: [...labels] };
  } catch {
    return { ok: true };
  }
}

/**
 * Redact-mode gate: returns a new payload with every matched secret span
 * replaced by `[REDACTED:<label>]`. Input is never mutated. Gate off or
 * non-object input → `{payload, redacted:false, labels:[]}` passthrough.
 */
export function redactWritePayload(payload, { config } = {}) {
  try {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { payload, redacted: false, labels: [] };
    }
    const opts = scanOptions(config);
    if (opts.gateEnabled === false) return { payload, redacted: false, labels: [] };

    const labels = new Set();
    let redacted = false;
    const redactValue = (value) => {
      if (typeof value === 'string') {
        const res = redactText(value, opts);
        for (const label of res.labels) labels.add(label);
        if (res.redacted) redacted = true;
        return res.text;
      }
      if (Array.isArray(value)) return value.map(redactValue);
      if (value && typeof value === 'object') {
        const out = {};
        for (const key of Object.keys(value)) out[key] = redactValue(value[key]);
        return out;
      }
      return value;
    };

    const next = { ...payload };
    if (typeof payload.text === 'string') next.text = redactValue(payload.text);
    if (typeof payload.provenance === 'string') next.provenance = redactValue(payload.provenance);
    if (payload.meta && typeof payload.meta === 'object') next.meta = redactValue(payload.meta);
    if (Array.isArray(payload.evidence)) {
      next.evidence = payload.evidence.map((ev) => {
        if (!ev || typeof ev !== 'object') return ev;
        const out = { ...ev };
        if (typeof ev.locator === 'string') out.locator = redactValue(ev.locator);
        if (typeof ev.fingerprint === 'string') out.fingerprint = redactValue(ev.fingerprint);
        return out;
      });
    }
    return { payload: next, redacted, labels: [...labels] };
  } catch {
    return { payload, redacted: false, labels: [] };
  }
}
