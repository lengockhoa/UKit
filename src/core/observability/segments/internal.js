/**
 * internal.js (TASK-006) — shared helpers for the segment store.
 *
 * Not part of the SPEC §8 public surface. Owns: on-disk layout constants,
 * bounded-IO wrapper, path-safety resolution, state file, checksums, and
 * segment enumeration. Public modules: readSegments.js, recovery.js,
 * retention.js.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

export const ACTIVE_FILE = 'active.jsonl';
export const STATE_FILE = '_state.json';
export const QUARANTINE_DIR = 'quarantine';
export const SEALED_RE = /^seg-(\d+)-([A-Za-z0-9_-]+)-([A-Za-z0-9_-]+)\.jsonl$/;
export const SEALED_ZST_RE = /^seg-(\d+)-([A-Za-z0-9_-]+)-([A-Za-z0-9_-]+)\.jsonl\.zst$/;

// Meta sidecar `compression` field values (SPEC §10): 'zst' sealed via
// zlib.zstdCompressSync, 'none' plain JSONL (legacy segments and Node <22.15).
export const COMPRESSION_ZST = 'zst';
export const COMPRESSION_NONE = 'none';

/** zlib provider for a policy/opts object — injectable for tests (policy.zlib). */
export function zlibOf(source) {
  const z = source && source.zlib;
  return z && typeof z === 'object' ? z : zlib;
}

let zstdProbe;

/**
 * True when zstd compression is usable on this runtime (Node ≥22.15).
 * Presence-checked against `zlib.zstdCompressSync`; the real-zlib result is
 * cached per process — an injected `source.zlib` is evaluated every call.
 */
export function zstdAvailable(source) {
  const z = source && source.zlib !== undefined ? zlibOf(source) : null;
  if (z) return typeof z.zstdCompressSync === 'function';
  if (zstdProbe === undefined) zstdProbe = typeof zlib.zstdCompressSync === 'function';
  return zstdProbe;
}

export const DEFAULT_IO_TIMEOUT_MS = 5000;

export const DEFAULT_POLICY = Object.freeze({
  maxSegmentBytes: 8 * 1024 * 1024,
  maxSegmentAgeMs: 24 * 60 * 60 * 1000,
  maxTotalBytes: 256 * 1024 * 1024,
  ioTimeoutMs: DEFAULT_IO_TIMEOUT_MS,
});

export function policyOf(policy) {
  return { ...DEFAULT_POLICY, ...(policy || {}) };
}

export function nowOf(policy) {
  return policy && Number.isFinite(policy.now) ? policy.now : Date.now();
}

export function ioTimeoutMsOf(policy) {
  const v = policy && policy.ioTimeoutMs;
  return Number.isFinite(v) ? v : DEFAULT_IO_TIMEOUT_MS;
}

/** Bounded IO: rejects with { code: 'IO_TIMEOUT' } after ms. ms <= 0 → immediate. */
export function withTimeout(promise, ms) {
  if (ms <= 0) {
    return Promise.reject(Object.assign(new Error('io timeout'), { code: 'IO_TIMEOUT' }));
  }
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(Object.assign(new Error('io timeout'), { code: 'IO_TIMEOUT' }));
    }, ms);
    if (timer.unref) timer.unref();
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Map an fs/timeout error to a static reason code. */
export function ioReason(err) {
  if (err && err.code === 'IO_TIMEOUT') return 'io_timeout';
  const code = err && err.code ? String(err.code).toLowerCase() : 'io_error';
  return `io_${code}`;
}

/** True when a raw path string carries a '..' segment. */
export function hasTraversal(rawPath) {
  return String(rawPath).split(/[\\/]+/).includes('..');
}

/**
 * Resolve a storage root safely.
 *  - rejects '..' segments outright (unsafe_root)
 *  - resolves symlinks; the real path must stay inside the real parent dir,
 *    so a symlinked root cannot escape its storage location
 *  - missing root is fine (exists:false) — callers create or treat as empty
 *
 * → { ok: true, root, exists } | { ok: false, reason }
 */
export async function resolveRoot(root, timeoutMs = DEFAULT_IO_TIMEOUT_MS) {
  if (typeof root !== 'string' || root.length === 0) {
    return { ok: false, reason: 'unsafe_root' };
  }
  if (hasTraversal(root)) {
    return { ok: false, reason: 'unsafe_root' };
  }
  const resolved = path.resolve(root);
  const parent = path.dirname(resolved);
  let parentReal;
  try {
    parentReal = await withTimeout(fs.promises.realpath(parent), timeoutMs);
  } catch (err) {
    return { ok: false, reason: ioReason(err) };
  }
  let real;
  try {
    real = await withTimeout(fs.promises.realpath(resolved), timeoutMs);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { ok: true, root: resolved, exists: false };
    }
    return { ok: false, reason: ioReason(err) };
  }
  // realpath canonicalizes the parent too (e.g. /var → /private/var on macOS),
  // so containment is checked against the real parent, not the literal path.
  if (real !== path.join(parentReal, path.basename(resolved))) {
    return { ok: false, reason: 'unsafe_root' };
  }
  return { ok: true, root: real, exists: true };
}

/**
 * Resolve an existing file inside its directory with the same containment
 * rule as resolveRoot. → { ok: true, path } | { ok: false, reason }
 */
export async function resolveFileInDir(filePath, timeoutMs = DEFAULT_IO_TIMEOUT_MS) {
  if (typeof filePath !== 'string' || filePath.length === 0 || hasTraversal(filePath)) {
    return { ok: false, reason: 'unsafe_path' };
  }
  const resolved = path.resolve(filePath);
  const parent = path.dirname(resolved);
  let parentReal;
  try {
    parentReal = await withTimeout(fs.promises.realpath(parent), timeoutMs);
  } catch (err) {
    return { ok: false, reason: ioReason(err) };
  }
  let real;
  try {
    real = await withTimeout(fs.promises.realpath(resolved), timeoutMs);
  } catch (err) {
    if (err && err.code === 'ENOENT') return { ok: false, reason: 'not_found' };
    return { ok: false, reason: ioReason(err) };
  }
  if (real !== path.join(parentReal, path.basename(resolved))) {
    return { ok: false, reason: 'unsafe_path' };
  }
  return { ok: true, path: real };
}

export function metaPathFor(segmentPath) {
  // Per-format sidecar: a .zst segment pairs with seg-*.jsonl.zst.meta.json so
  // an orphaned plain .jsonl (crash mid-seal) can never inherit the zst meta.
  return segmentPath.endsWith('.jsonl.zst')
    ? `${segmentPath}.meta.json`
    : segmentPath.replace(/\.jsonl$/, '.meta.json');
}

export function sha256Buffer(buf) {
  return 'sha256:' + crypto.createHash('sha256').update(buf).digest('hex');
}

const STATE_DEFAULTS = Object.freeze({
  next_segment_seq: 1,
  expired_segments: 0,
  quarantined_segments: 0,
  disabled: false,
  active_since_ms: null,
});

/**
 * Marks a readState result synthesized from a FAILED read (corrupt file,
 * transient EACCES/IO_TIMEOUT, non-object payload). Symbols never serialize,
 * so the marker is in-memory only. Fail-closed gating still reads the flag
 * via `state.disabled`; writeState refuses to persist marked state — a
 * transient read error must never be committed as durable `disabled:true`.
 */
export const STATE_READ_FAILED = Symbol('ukit.observability.stateReadFailed');

/** Best-effort state read; a missing file is "no state yet", corrupt is closed. */
export async function readState(root, timeoutMs = DEFAULT_IO_TIMEOUT_MS) {
  try {
    const raw = await withTimeout(fs.promises.readFile(path.join(root, STATE_FILE), 'utf8'), timeoutMs);
    const parsed = JSON.parse(raw);
    // TASK-C91-015 (W3-OB3): fail closed on unreadable/invalid state — a
    // torn _state.json that defaults to disabled:false would keep the
    // total-size gate open through corruption. ENOENT alone is the open
    // default; anything else (or a non-object payload) is disabled:true
    // until a clean write re-enables the store. The state is MARKED
    // (STATE_READ_FAILED) so it is never persisted back — it synthesizes
    // values, not facts.
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...STATE_DEFAULTS, disabled: true, [STATE_READ_FAILED]: true };
    }
    return { ...STATE_DEFAULTS, ...parsed };
  } catch (err) {
    if (err && err.code === 'ENOENT') return { ...STATE_DEFAULTS };
    return { ...STATE_DEFAULTS, disabled: true, [STATE_READ_FAILED]: true };
  }
}

export async function writeState(root, state, timeoutMs = DEFAULT_IO_TIMEOUT_MS) {
  // TASK-C91-015 (W3-OB3): atomic publish — tmp sibling + rename so a
  // crash mid-write leaves the previous _state.json (or none), never a
  // torn file that readState must fail closed on. A state synthesized from
  // a failed read is never published: persisting it would turn a transient
  // I/O error into permanent disabled:true that never heals.
  if (state && state[STATE_READ_FAILED]) return false;
  const statePath = path.join(root, STATE_FILE);
  const tmpPath = `${statePath}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  try {
    await withTimeout(fs.promises.writeFile(tmpPath, JSON.stringify(state, null, 2)), timeoutMs);
    await withTimeout(fs.promises.rename(tmpPath, statePath), timeoutMs);
    return true;
  } catch {
    try { await fs.promises.unlink(tmpPath); } catch { /* best-effort */ }
    return false;
  }
}


export function sanitizeNameComponent(value) {
  const s = typeof value === 'string' && value.length > 0 ? value : 'unknown';
  return s.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'unknown';
}

/**
 * Enumerate the segment directory.
 * → { ok: true, sealed: [{ name, seq, path, size, compressed }], active: { path, size } | null,
 *     skipped: [{ name, reason }] }
 *   | { ok: false, reason }
 * Symlinks are never followed — reported as skipped. Foreign .jsonl/.jsonl.zst
 * files that match neither the active nor sealed naming scheme are skipped,
 * never read. `compressed` marks seg-*.jsonl.zst entries (zstd-sealed).
 */
export async function listSegments(root, timeoutMs = DEFAULT_IO_TIMEOUT_MS) {
  let entries;
  try {
    entries = await withTimeout(fs.promises.readdir(root, { withFileTypes: true }), timeoutMs);
  } catch (err) {
    if (err && err.code === 'ENOENT') return { ok: true, sealed: [], active: null, skipped: [] };
    return { ok: false, reason: ioReason(err) };
  }
  const sealed = [];
  const skipped = [];
  let active = null;
  for (const entry of entries) {
    const name = entry.name;
    if (name === QUARANTINE_DIR || name === STATE_FILE || name.endsWith('.meta.json')) continue;
    if (!name.endsWith('.jsonl') && !name.endsWith('.jsonl.zst')) continue;
    if (entry.isSymbolicLink()) {
      skipped.push({ name, reason: 'symlink_skipped' });
      continue;
    }
    if (!entry.isFile()) {
      skipped.push({ name, reason: 'not_regular_file' });
      continue;
    }
    const full = path.join(root, name);
    let size = 0;
    try {
      size = (await withTimeout(fs.promises.stat(full), timeoutMs)).size;
    } catch {
      skipped.push({ name, reason: 'stat_failed' });
      continue;
    }
    if (name === ACTIVE_FILE) {
      active = { path: full, size };
      continue;
    }
    const m = SEALED_RE.exec(name);
    const mz = m ? null : SEALED_ZST_RE.exec(name);
    if (m || mz) {
      const hit = m || mz;
      sealed.push({ name, seq: Number.parseInt(hit[1], 10), path: full, size, compressed: Boolean(mz) });
    } else {
      skipped.push({ name, reason: 'unrecognized_segment_name' });
    }
  }
  sealed.sort((a, b) => a.seq - b.seq || a.name.localeCompare(b.name));
  return { ok: true, sealed, active, skipped };
}

/** Total bytes held in live segment files (meta/state excluded). */
export function totalSegmentBytes(listing) {
  let total = listing.active ? listing.active.size : 0;
  for (const seg of listing.sealed) total += seg.size;
  return total;
}
