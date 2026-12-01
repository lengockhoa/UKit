/**
 * manifest.js (TASK-011, SPEC §5 DF-FR11, §8) — support-bundle manifest
 * build/verify: sha256 checksums, byte sizes, coverage + privacy
 * (redaction_version) declarations.
 *
 *   buildManifest({ files, generated_at?, coverage?, caps?,
 *                   project_ref_pseudonym?, ...extra }) → manifest object
 *   verifyManifest(manifest, entries, { strict? })
 *     → { ok: true, manifest } | { ok: false, reason, details? }
 *
 * `entries` is a Map<string, Buffer> of archive/dir members. With
 * `strict: true` (archive inputs) every member must be listed in the
 * manifest — unlisted entries are rejected as smuggled content. With
 * `strict: false` (directory inputs) foreign files are ignored, matching
 * the projector's ownership rule: a support dir may contain user files.
 *
 * Format versioning (SPEC §12 / test 5): the interchange contract is the
 * `format` marker `ukit-support/<N>` — independent of schema_version,
 * metric_version, redaction_version, and the UKit release version. A
 * reader accepts only the major it implements; anything else is an
 * explicit `unsupported_format_version` rejection, never a silent skip.
 */

import crypto from 'node:crypto';

import { SUPPORT_FORMAT } from './projector.js';
import { REDACTION_VERSION } from '../privacy/allowlist.js';
import { METRIC_VERSION } from '../analytics/summary.js';

export { SUPPORT_FORMAT };

export const MANIFEST_NAME = 'manifest.json';

/** Flat bundle namespace: no directories, no separators, no dotfiles. */
export const ENTRY_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * A member name is safe only when it is a flat, relative, portable file
 * name — no separators, no traversal, no drive letters, no dotfiles.
 */
export function isSafeEntryName(name) {
  return typeof name === 'string' && ENTRY_NAME_RE.test(name);
}

/**
 * @param {object} opts
 * @param {Object<string, string|Buffer>} opts.files — file set; the
 *   manifest itself is excluded from its own checksum map.
 * @returns {object} manifest
 */
export function buildManifest(opts = {}) {
  const files = isPlainObject(opts.files) ? opts.files : {};
  const fileEntries = {};
  for (const [name, content] of Object.entries(files)) {
    if (name === MANIFEST_NAME) continue;
    const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
    fileEntries[name] = { sha256: `sha256:${sha256Hex(buf)}`, bytes: buf.length };
  }
  const { files: _omit, ...rest } = opts;
  return {
    format: SUPPORT_FORMAT,
    generated_at: typeof opts.generated_at === 'string' ? opts.generated_at : new Date().toISOString(),
    redaction_version: REDACTION_VERSION,
    metric_version: METRIC_VERSION,
    ...rest,
    files: fileEntries,
  };
}

/**
 * Verify a parsed manifest against archive/dir members.
 *
 * @param {object} manifest parsed manifest.json
 * @param {Map<string, Buffer>} entries member name → raw bytes
 * @param {{ strict?: boolean }} [opts] strict = reject unlisted members
 * @returns {{ ok: true, manifest: object } | { ok: false, reason: string, details?: object }}
 */
export function verifyManifest(manifest, entries, opts = {}) {
  const strict = opts.strict !== false;
  if (!isPlainObject(manifest)) {
    return { ok: false, reason: 'invalid_manifest' };
  }
  if (manifest.format !== SUPPORT_FORMAT) {
    return {
      ok: false,
      reason: 'unsupported_format_version',
      details: { format: manifest.format ?? null, supported: [SUPPORT_FORMAT] },
    };
  }
  if (!isPlainObject(manifest.files)) {
    return { ok: false, reason: 'invalid_manifest' };
  }

  const listed = Object.keys(manifest.files);
  for (const name of listed) {
    if (!isSafeEntryName(name)) {
      return { ok: false, reason: 'unsafe_entry_name', details: { name } };
    }
  }

  const missing = listed.filter((name) => !entries.has(name));
  if (missing.length > 0) {
    return { ok: false, reason: 'missing_files', details: { missing } };
  }

  if (strict) {
    const unlisted = [...entries.keys()].filter(
      (name) => name !== MANIFEST_NAME && !Object.hasOwn(manifest.files, name),
    );
    if (unlisted.length > 0) {
      return { ok: false, reason: 'unlisted_entries', details: { unlisted } };
    }
  }

  const mismatched = [];
  for (const [name, entry] of Object.entries(manifest.files)) {
    const buf = entries.get(name);
    const expected = typeof entry === 'object' && entry !== null ? entry.sha256 : null;
    const actual = `sha256:${sha256Hex(buf)}`;
    if (expected !== actual) mismatched.push(name);
  }
  if (mismatched.length > 0) {
    return { ok: false, reason: 'checksum_mismatch', details: { mismatched } };
  }

  return { ok: true, manifest };
}
