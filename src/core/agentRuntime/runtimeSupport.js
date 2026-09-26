/**
 * agentRuntime/runtimeSupport.js — decision-first-runtime G7 (DR-10),
 * SPEC §2 G7-FR03, §4, §5.
 *
 * buildRuntimeSupportRecords(dir, opts?)
 *   → { version, records[], coverage, redaction_version }
 *
 * Pure reader over the eventStore journals: each operation becomes one
 * bounded support record carrying counts/codes/timings/artifact digests
 * ONLY. `safePayload` strings are never copied into records — the only
 * payload-derived values are state names, typed codes (safePayload.code /
 * resolution / exit_code), and artifact sha256 digests. Every record is
 * passed through sanitizeForSupport (default-deny, second privacy
 * boundary): rejections are drop-and-count, never repaired, never
 * bypassed.
 *
 * Invariants:
 *   - operationIds are pseudonymized per call (bundle-local salted
 *     sha256, projector.js convention) — raw IDs never appear in output.
 *   - no writes to journals/runtime storage; no config reads.
 *   - corrupt journals and unreadable dirs degrade to typed coverage —
 *     never throw raw, never fabricate records.
 *   - bounds: maxRecords / maxBytes caps are drop-and-count.
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

import { readJournal } from './eventStore.js';
import { listHostAdapters } from './adapters.js';
import { sanitizeForSupport } from '../observability/privacy/sanitizeForSupport.js';
import { REDACTION_VERSION } from '../observability/privacy/allowlist.js';

export const SUPPORT_RECORDS_VERSION = 'ukit-runtime-support/1';

const JOURNAL_DIR = 'events';

export const DEFAULT_CAPS = Object.freeze({
  maxRecords: 2000,
  maxBytes: 8 * 1024 * 1024,
});

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

/** Bundle-local pseudonym: deterministic within one call, salted per call. */
function pseudonymizer(salt) {
  const cache = new Map();
  return (value) => {
    let pseudo = cache.get(value);
    if (!pseudo) {
      pseudo = `ref-${sha256Hex(`${salt}:${value}`).slice(0, 16)}`;
      cache.set(value, pseudo);
    }
    return pseudo;
  };
}

async function listOperationIds(dir) {
  let names;
  try {
    names = await fs.readdir(path.join(dir, JOURNAL_DIR));
  } catch {
    return [];
  }
  return names
    .filter((n) => n.endsWith('.jsonl'))
    .map((n) => n.slice(0, -'.jsonl'.length))
    .sort();
}

/**
 * Artifact digest refs only — `path` (a raw filesystem path) is never
 * emitted. Object refs contribute `{name: stream, fingerprint: sha256}`;
 * opaque string refs contribute a salted digest pseudonym.
 */
function artifactDigests(events, pseudo) {
  const out = [];
  for (const event of events) {
    for (const ref of event.artifactRefs ?? []) {
      if (ref && typeof ref === 'object' && typeof ref.sha256 === 'string') {
        out.push({
          name: typeof ref.stream === 'string' ? ref.stream : 'artifact',
          fingerprint: ref.sha256,
        });
      } else if (typeof ref === 'string' && ref.length > 0) {
        out.push({ name: 'artifact', fingerprint: sha256Hex(`ref:${ref}`).slice(0, 32) });
      }
    }
  }
  return out.slice(0, 32);
}

/**
 * Summarize one operation journal into a support-view payload.
 * Counts/codes/timings/digests only — no safePayload strings are copied
 * except state names and typed code fields, which the support gate then
 * re-verifies (default-deny).
 */
function summarize(events, pseudo) {
  let status = 'unknown';
  let firstAt = NaN;
  let lastAt = NaN;
  const typeCounts = new Map();
  const errorCodes = new Set();
  const reasonCodes = new Set();

  for (const event of events) {
    typeCounts.set(event.eventType, (typeCounts.get(event.eventType) ?? 0) + 1);
    const t = Date.parse(event.observedAt);
    if (!Number.isNaN(t)) {
      if (Number.isNaN(firstAt) || t < firstAt) firstAt = t;
      if (Number.isNaN(lastAt) || t > lastAt) lastAt = t;
    }
    const sp = event.safePayload;
    if (sp && typeof sp === 'object') {
      if (event.eventType === 'operation.transition' && typeof sp.to === 'string') {
        status = sp.to;
      }
      if (typeof sp.code === 'string') errorCodes.add(sp.code);
      if (typeof sp.resolution === 'string') reasonCodes.add(sp.resolution);
      if (Number.isFinite(sp.exit_code) && sp.exit_code !== 0) {
        errorCodes.add(`exit_${sp.exit_code}`);
      }
    }
  }

  const payload = {
    status,
    count: events.length,
    duration_ms: Number.isNaN(firstAt) ? 0 : Math.max(0, lastAt - firstAt),
    type: [...typeCounts.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, count]) => ({ name, count })),
    error_code: [...errorCodes].sort(),
    reason_code: [...reasonCodes].sort(),
    fingerprint: artifactDigests(events, pseudo),
  };
  return payload;
}

/**
 * Build privacy-sanitized support records for every operation journal
 * under `dir/events/`.
 *
 * @param {string} dir eventStore root
 * @param {object} [opts]
 * @param {string} [opts.salt] pseudonym salt (default: random per call)
 * @param {number} [opts.maxRecords] cap on emitted records (drop-and-count)
 * @param {number} [opts.maxBytes] cap on total serialized record bytes
 * @param {(text:string)=>{hasSecret:boolean}} [opts.scanner] gate scanner
 * @returns {Promise<{version:string, records:object[],
 *   coverage:{read:number, rejected_records:number,
 *   rejection_reasons:object, dropped_records:number},
 *   redaction_version:string}>}
 */
export async function buildRuntimeSupportRecords(dir, opts = {}) {
  const salt = typeof opts.salt === 'string' && opts.salt.length > 0
    ? opts.salt
    : crypto.randomBytes(16).toString('hex');
  const maxRecords = Number.isInteger(opts.maxRecords) && opts.maxRecords >= 0
    ? opts.maxRecords
    : DEFAULT_CAPS.maxRecords;
  const maxBytes = Number.isInteger(opts.maxBytes) && opts.maxBytes > 0
    ? opts.maxBytes
    : DEFAULT_CAPS.maxBytes;
  const gate = typeof opts.scanner === 'function'
    ? (rec) => sanitizeForSupport(rec, { scanner: opts.scanner })
    : (rec) => sanitizeForSupport(rec);
  const pseudo = pseudonymizer(salt);

  const coverage = {
    read: 0,
    rejected_records: 0,
    rejection_reasons: {},
    dropped_records: 0,
  };
  const reject = (reason) => {
    coverage.rejected_records += 1;
    coverage.rejection_reasons[reason] =
      (coverage.rejection_reasons[reason] ?? 0) + 1;
  };

  const records = [];
  let bytes = 0;
  let capped = false;

  for (const operationId of await listOperationIds(dir)) {
    coverage.read += 1;

    const events = [];
    try {
      for await (const event of readJournal(dir, operationId)) {
        events.push(event);
      }
    } catch (err) {
      // typed store errors only; never propagate raw
      reject(typeof err?.code === 'string' ? err.code : 'journal_unreadable');
      continue;
    }

    const record = {
      record_type: 'operation_summary',
      semantic_name: 'agentRuntime.operation.summary',
      schema_version: '1',
      record_id: pseudo(operationId),
      sequence: events.length > 0 ? events[events.length - 1].seq : 0,
      privacy_class: 'internal',
      payload: summarize(events, pseudo),
      origin: 'agentRuntime.eventStore',
      redaction_version: REDACTION_VERSION,
    };

    const verdict = gate(record);
    if (!verdict.ok) {
      reject(verdict.reason);
      continue;
    }

    const size = Buffer.byteLength(JSON.stringify(verdict.record), 'utf8');
    if (capped || records.length >= maxRecords || bytes + size > maxBytes) {
      capped = true;
      coverage.dropped_records += 1;
      continue;
    }
    records.push(verdict.record);
    bytes += size;
  }

  return {
    version: SUPPORT_RECORDS_VERSION,
    records,
    coverage,
    redaction_version: REDACTION_VERSION,
  };
}

/**
 * V-02 (AGENT_VM_RUNTIME_PLAN item V2): per-host capability map for the
 * owned-runner lanes. Pure delegation to `listHostAdapters` — every lane
 * reports `{supported, reason, completionApi, primitives}` honestly:
 * 'supported' only with declared live host E2E, 'unsupported-probe'
 * when primitives exist but live evidence is missing, 'unsupported'
 * with a typed reason otherwise. No journal reads, no fs writes.
 *
 * @param {object} [opts] forwarded to probeHostAdapter (spawnImpl,
 *   killImpl, probeImpl, platform, liveHostE2E)
 * @returns {{[host:string]: {supported:string, reason:string|null,
 *   completionApi:string|null, primitives:object}}}
 */
export function buildHostCapabilityMap(opts = {}) {
  return listHostAdapters(opts);
}
