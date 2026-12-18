// memoryFreshness.js — bounded freshness resolver for v2 memory records.
//
// Maps a record's evidence to { state: 'fresh'|'stale'|'unknown', detail }
// using file fingerprints and caller-supplied watermarks. `unknown` is a
// label, never an upgrade. I/O is capped at MAX_EVIDENCE (8) stat calls per
// record — evidence locators only, no directory walks, no git spawns.
//
// Contract (SPEC §5 FR-003/FR-004, §8):
//   resolveRecordFreshness(record, { projectRoot, watermarks?, now? })
//     -> Promise<{ state, detail }>   // never rejects
//   fileFingerprint(absPath)
//     -> Promise<'fs:<mtimeMs>:<size>'|null>

import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { MAX_EVIDENCE } from './records.js';

const FRESH = 'fresh';
const STALE = 'stale';
const UNKNOWN = 'unknown';

/**
 * fileFingerprint(absPath) → 'fs:<mtimeMs>:<size>' or null on any fs error.
 */
export async function fileFingerprint(absPath) {
  try {
    const st = await fsp.stat(absPath);
    if (!st.isFile()) return null;
    return `fs:${st.mtimeMs}:${st.size}`;
  } catch {
    return null;
  }
}

async function sha1Fingerprint(absPath) {
  try {
    const buf = await fsp.readFile(absPath);
    return `sha1:${crypto.createHash('sha1').update(buf).digest('hex')}`;
  } catch {
    return null;
  }
}

// Resolve a file-evidence locator against projectRoot. Returns the absolute
// path when it stays inside projectRoot, else null (unverifiable — never
// followed). Absolute locators are used as-is but must still land inside
// projectRoot.
function resolveLocator(projectRoot, locator) {
  if (typeof locator !== 'string' || locator.length === 0) return null;
  const root = path.resolve(projectRoot);
  const abs = path.resolve(root, locator);
  if (abs !== root && !abs.startsWith(root + path.sep)) return null;
  return abs;
}

async function checkFileEvidence(projectRoot, entry) {
  const abs = resolveLocator(projectRoot, entry.locator);
  if (abs == null) return { state: UNKNOWN, detail: 'locator-unverifiable' };

  // Symlink defense (SPEC §14): a locator that resolves inside projectRoot
  // but lands on a symlink pointing outside must never be followed — the
  // realpath containment check makes escapes unverifiable → 'unknown'.
  // Realpath containment covers symlinked intermediate directories too, not
  // just a symlinked final component. A missing path falls through to stat.
  try {
    const real = await fsp.realpath(abs);
    const root = path.resolve(projectRoot);
    const realRoot = await fsp.realpath(root).catch(() => root);
    const inside = (r, base) => r === base || r.startsWith(base + path.sep);
    if (!inside(real, realRoot) && !inside(real, root)) {
      return { state: UNKNOWN, detail: 'locator-unverifiable' };
    }
  } catch {
    // realpath failure (ENOENT etc.) → the normal stat path maps it to
    // 'file-missing' or 'file-unverified'.
  }

  const fp = entry.fingerprint;
  if (typeof fp === 'string' && fp.startsWith('sha1:')) {
    const actual = await sha1Fingerprint(abs);
    if (actual == null) {
      // Distinguish missing file from unreadable file.
      const probe = await fileFingerprint(abs);
      if (probe == null) {
        try {
          await fsp.stat(abs);
          return { state: UNKNOWN, detail: 'file-unverified' }; // exists, unreadable
        } catch {
          return { state: STALE, detail: 'file-missing' };
        }
      }
      return { state: UNKNOWN, detail: 'file-unverified' };
    }
    return actual === fp
      ? { state: FRESH, detail: 'file-match' }
      : { state: STALE, detail: 'file-changed' };
  }

  let st;
  try {
    st = await fsp.stat(abs);
  } catch (err) {
    if (err && err.code === 'ENOENT') return { state: STALE, detail: 'file-missing' };
    return { state: UNKNOWN, detail: 'file-unverified' };
  }
  if (!st.isFile()) return { state: STALE, detail: 'file-missing' };

  if (typeof fp !== 'string' || fp.length === 0) {
    return { state: UNKNOWN, detail: 'file-unverified' };
  }
  if (fp.startsWith('fs:')) {
    return `fs:${st.mtimeMs}:${st.size}` === fp
      ? { state: FRESH, detail: 'file-match' }
      : { state: STALE, detail: 'file-changed' };
  }
  // Unrecognized fingerprint scheme — cannot verify.
  return { state: UNKNOWN, detail: 'file-unverified' };
}

// Non-file evidence (command|ledger|manual|import): compare the caller-
// supplied watermarks[kind] against the observed watermark. String
// watermarks (e.g. command → head sha) compare against entry.locator;
// numeric watermarks (e.g. ledger → generation/epoch) compare against
// entry.observed_at, falling back to record.revision.
// The writer stores commit evidence as `commit:<sha>` (writeGate accepts that or a bare 7-40 hex sha) while the
// command watermark is the bare HEAD sha, so compare the sha itself: prefix stripped, case folded, abbreviated ok.
export function sameWatermark(wm, locator) {
  if (wm === locator) return true;
  const sha = (v) => {
    const m = /^(?:commit:)?([0-9a-f]{7,40})$/i.exec(String(v ?? '').trim());
    return m ? m[1].toLowerCase() : null;
  };
  const a = sha(wm); const b = sha(locator);
  if (!a || !b) return false;
  return a.length >= b.length ? a.startsWith(b) : b.startsWith(a);
}

function checkWatermarkEvidence(entry, record, watermarks) {
  const wm = watermarks != null ? watermarks[entry.kind] : undefined;
  if (wm == null) return { state: UNKNOWN, detail: 'watermark-missing' };
  if (typeof wm === 'string') {
    return sameWatermark(wm, entry.locator)
      ? { state: FRESH, detail: 'watermark-match' }
      : { state: STALE, detail: 'watermark-stale' };
  }
  if (typeof wm === 'number' && Number.isFinite(wm)) {
    const observed = Number.isFinite(entry.observed_at)
      ? entry.observed_at
      : record.revision;
    return observed === wm
      ? { state: FRESH, detail: 'watermark-match' }
      : { state: STALE, detail: 'watermark-stale' };
  }
  return { state: UNKNOWN, detail: 'watermark-missing' };
}

/**
 * resolveRecordFreshness(record, { projectRoot, watermarks = {}, now } = {})
 *   → Promise<{ state: 'fresh'|'stale'|'unknown', detail: string }>
 *
 * Aggregate precedence: any stale → stale; else any unknown → unknown;
 * else fresh. Never rejects — every per-entry error degrades to `unknown`.
 */
export async function resolveRecordFreshness(record, { projectRoot, watermarks = {}, now } = {}) {
  void now;
  try {
    const evidence = Array.isArray(record?.evidence) ? record.evidence : [];
    if (evidence.length === 0) return { state: UNKNOWN, detail: 'no-evidence' };

    let sawStale = false;
    let sawUnknown = false;
    let firstDetail = 'no-evidence';

    for (const entry of evidence.slice(0, MAX_EVIDENCE)) {
      let verdict;
      try {
        if (entry != null && entry.kind === 'file') {
          verdict = await checkFileEvidence(projectRoot, entry);
        } else {
          verdict = checkWatermarkEvidence(entry ?? {}, record ?? {}, watermarks);
        }
      } catch {
        verdict = { state: UNKNOWN, detail: 'file-unverified' };
      }
      if (verdict.state === STALE) {
        if (!sawStale) firstDetail = verdict.detail;
        sawStale = true;
      } else if (verdict.state === UNKNOWN) {
        if (!sawStale && !sawUnknown) firstDetail = verdict.detail;
        sawUnknown = true;
      } else if (!sawStale && !sawUnknown) {
        firstDetail = verdict.detail;
      }
    }

    if (sawStale) return { state: STALE, detail: firstDetail };
    if (sawUnknown) return { state: UNKNOWN, detail: firstDetail };
    return { state: FRESH, detail: firstDetail };
  } catch {
    return { state: UNKNOWN, detail: 'resolver-error' };
  }
}
