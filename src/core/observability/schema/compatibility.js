// Registry compatibility — SPEC W1 G1-FR02, §4.
//
//   checkRegistryCompatibility(prev, next, options?) → { ok, violations }
//   validateEnvelopeSchemaVersion(record) → { ok } | { ok, reason }
//
// Enforces the frozen registry lifecycle rules mechanically, not by
// convention: entries are append-only. New keys and new OPTIONAL metadata
// fields are additive and tolerated; mutating an existing entry's meaning
// (definition, unit, privacy floor) in place, removing a key, resurrecting
// a deprecated entry, or re-dating an entry's introduced_version is a
// breaking change that requires a new SCHEMA_VERSION major — never an
// in-place edit.
//
// Violation codes are a static closed set:
//   meaning_changed         — definition/unit/privacy_class mutated in place
//   removed                 — a key present in prev is absent in next
//   deprecated_resurrected  — a deprecated entry lost its deprecation marker
//   major_required          — introduced_version was rewritten on an
//                             existing entry (re-dating history) or the
//                             registry's own version marker regressed

import { SCHEMA_VERSION } from './constants.js';

export const COMPATIBILITY_VIOLATION_CODES = Object.freeze([
  'meaning_changed',
  'removed',
  'deprecated_resurrected',
  'major_required',
]);

// Fields whose mutation changes what an entry MEANS. New optional fields
// not in this list (e.g. additional hints) are additive and tolerated.
const MEANING_FIELDS = ['definition', 'unit', 'privacy_class'];

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isDeprecated(entry) {
  return entry.deprecated !== undefined && entry.deprecated !== null;
}

/**
 * Compare two registry snapshots ({ key: entry }) under the additive-only
 * lifecycle contract. `prev`/`next` may be SEMANTIC_REGISTRY, REASON_CODES,
 * or any same-shaped registry map.
 *
 * @param {object} prev — earlier registry snapshot.
 * @param {object} next — candidate registry snapshot.
 * @param {{ schemaVersion?: number }} [options] — the schema major the next
 *   snapshot ships under. Breaking changes are only legitimate when this is
 *   a NEW major (> SCHEMA_VERSION); defaults to the current SCHEMA_VERSION,
 *   so callers must opt into a major bump explicitly.
 * @returns {{ ok: boolean, violations: Array<{ code: string, key: string }> }}
 */
export function checkRegistryCompatibility(prev, next, options = {}) {
  const violations = [];
  const prevRegistry = isPlainObject(prev) ? prev : {};
  const nextRegistry = isPlainObject(next) ? next : {};
  const schemaVersion = options.schemaVersion === undefined ? SCHEMA_VERSION : options.schemaVersion;

  // A declared major bump opens a new registry lineage — breaking changes
  // are legitimate there and there is nothing to enforce on this contract.
  if (Number.isInteger(schemaVersion) && schemaVersion > SCHEMA_VERSION) {
    return { ok: true, violations: [] };
  }
  // A regressed major marker is always invalid.
  if (schemaVersion !== SCHEMA_VERSION) {
    return { ok: false, violations: [{ code: 'major_required', key: 'schema_version' }] };
  }
  // Same-major snapshot pair: enforce the additive-only lifecycle rules.

  for (const key of Object.keys(prevRegistry)) {
    const before = prevRegistry[key];
    const after = nextRegistry[key];

    if (after === undefined) {
      violations.push({ code: 'removed', key });
      continue;
    }
    if (!isPlainObject(before) || !isPlainObject(after)) {
      violations.push({ code: 'meaning_changed', key });
      continue;
    }

    // Re-dating an existing entry's introduced_version rewrites registry
    // history — always a major boundary, never an in-place edit.
    if (before.introduced_version !== after.introduced_version) {
      violations.push({ code: 'major_required', key });
    }

    if (isDeprecated(before) && !isDeprecated(after)) {
      violations.push({ code: 'deprecated_resurrected', key });
    }

    for (const field of MEANING_FIELDS) {
      if (before[field] === undefined && after[field] === undefined) continue;
      // A missing field on either side is not a meaning change — older
      // snapshots simply did not carry the metadata.
      if (before[field] === undefined || after[field] === undefined) continue;
      if (before[field] !== after[field]) {
        violations.push({ code: 'meaning_changed', key });
        break;
      }
    }
  }

  return { ok: violations.length === 0, violations };
}

/**
 * Gate a semantic envelope on its declared schema major. The version gate
 * itself never inspects fields — compatibility is judged ONLY on
 * `schema_version` (envelope-field strictness lives in
 * validateSemanticRecord).
 *
 * @param {object} record — candidate semantic envelope.
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function validateEnvelopeSchemaVersion(record) {
  if (!isPlainObject(record)) {
    return { ok: false, reason: 'record must be a plain object' };
  }
  const version = record.schema_version;
  if (!Number.isInteger(version)) {
    return { ok: false, reason: `schema_version must be an integer (got ${JSON.stringify(version)})` };
  }
  if (version !== SCHEMA_VERSION) {
    return {
      ok: false,
      reason: `unsupported schema_version ${version} — this major requires schema ${version} support; supported: ${SCHEMA_VERSION}`,
    };
  }
  return { ok: true };
}

/**
 * Reader tolerance check (DF2-FR01): a v1 reader can consume records that
 * carry v1.1 additive envelope fields (agent_id, project_instance_id,
 * sampling) because the additive contract keeps schema_version at 1.
 * The check gates on schema_version and REPORTS which fields were newer
 * than the reader's known set — tolerance is observed, not assumed.
 *
 * @param {object} record — candidate semantic envelope.
 * @returns {{ ok: true, newerFields: string[] } | { ok: false, reason: string }}
 */
export function checkReaderTolerance(record) {
  const gate = validateEnvelopeSchemaVersion(record);
  if (!gate.ok) return gate;
  const newerFields = Object.keys(record).filter((key) => !V1_0_ENVELOPE_FIELDS.has(key));
  return { ok: true, newerFields };
}

// The v1.0 baseline envelope — what a reader frozen before the v1.1
// additive release knows about. `redaction_version` is the stamp
// sanitizeObserved adds before persistence; v1.1's agent_id,
// project_instance_id and sampling are intentionally ABSENT so the check
// reports them as tolerated-but-newer.
const V1_0_ENVELOPE_FIELDS = new Set([
  'record_type',
  'semantic_name',
  'schema_version',
  'record_id',
  'trace_id',
  'span_id',
  'parent_span_id',
  'execution_id',
  'session_id',
  'project_ref',
  'boot_id',
  'writer_id',
  'sequence',
  'wall_time_utc',
  'monotonic_ns',
  'importance',
  'privacy_class',
  'origin',
  'payload',
  'redaction_version',
]);
