/**
 * import.js (TASK-011, SPEC §5 DF-FR11, §8, §10) — untrusted support-bundle
 * import with bounded validation.
 *
 *   validateSupportBundle({ path } | { buffer })
 *     → Promise<{ ok: true, bundle } | { ok: false, reason, details? }>
 *
 * Input is either a bundle directory (a `UKit Support` folder), a zip
 * file path, or a zip Buffer. Zip parsing uses Node built-ins only —
 * STORED and DEFLATE entries via zlib; no new dependency (PLAN §7).
 *
 * Validation order (fail-fast, first reason wins):
 *   input shape → container parse (zip EOCD/CD/local headers, or dir
 *   listing) → one-folder unwrap (zip only: if every member shares
 *   exactly one `Prefix/…` root — an OS "Compress folder" bundle — the
 *   prefix is stripped; prefix-only dir entries are ignored; mixed-root
 *   archives keep raw names and fail below) → symlink check (unix mode
 *   in CD external attrs, `symlink_entry`) → per-entry name safety
 *   (flat namespace, no traversal, no absolute/drive/backslash) →
 *   compression method allowlist → entry/total size caps → zip-bomb
 *   ratio → CRC32 + declared-size integrity → manifest presence →
 *   manifest format/checksum/member verification → file-type allowlist
 *   (.md/.json/.jsonl) → records.jsonl line parsing.
 *
 * Defense invariants:
 *   - Nothing is ever executed, sourced, or written outside the input
 *     location. Entries are data; extraction is in-memory only.
 *   - Prose is untrusted: injection-looking strings are imported
 *     verbatim and flagged (`untrusted_prose_present`, per-file
 *     `injection_signals`), never parsed as instructions.
 *   - Format versioning is explicit: only `format: ukit-support/1` is
 *     accepted; any other value (or none) is `unsupported_format_version`,
 *     never a silent skip. The interchange format is independent of
 *     schema_version / metric_version / redaction_version / UKit version.
 *   - Project refs stay bundle-local pseudonyms; imported records get a
 *     fresh research-local `import_id` plus per-line provenance — raw
 *     source identifiers are never re-derived or trusted.
 *
 * Research import store: this module is pure validation — it writes
 * NOTHING. Callers persisting an accepted bundle MUST use a research
 * store separate from the canonical segment root (e.g.
 * `<observability-root>/imports/<import_id>/`); retention/deletion of an
 * import is owned by that store and never touches canonical telemetry —
 * deleting an import drops only the imported copy.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

import { ioReason } from '../segments/internal.js';
import { verifyManifest, isSafeEntryName, MANIFEST_NAME } from './manifest.js';

/** Hard bounds — a support bundle is small by design (projector cap ≈ 2 MB). */
export const IMPORT_LIMITS = Object.freeze({
  MAX_ENTRIES: 512,
  MAX_ENTRY_BYTES: 16 * 1024 * 1024,
  MAX_TOTAL_BYTES: 32 * 1024 * 1024,
  /** Reject when declared uncompressed total exceeds archive size × this. */
  MAX_RATIO: 100,
  /** …but only above this floor, so tiny archives can't false-positive. */
  RATIO_FLOOR_BYTES: 256 * 1024,
  ALLOWED_EXTENSIONS: new Set(['.md', '.json', '.jsonl']),
});

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const EOCD_MIN = 22;
const EOCD_SEARCH = 22 + 0xffff; // EOCD + max comment length

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(reason, details) {
  return details === undefined ? { ok: false, reason } : { ok: false, reason, details };
}

// ---------------------------------------------------------------------------
// Zip container parsing (STORED + DEFLATE, central-directory driven)
// ---------------------------------------------------------------------------

function findEocd(buf) {
  const start = Math.max(0, buf.length - EOCD_SEARCH);
  for (let i = buf.length - EOCD_MIN; i >= start; i -= 1) {
    if (buf.readUInt32LE(i) === EOCD_SIG) return i;
  }
  return -1;
}

/**
 * Parse + extract a zip buffer into Map<name, Buffer>. All bounds are
 * checked against DECLARED central-directory sizes before any byte is
 * inflated, so bombs are rejected on metadata alone.
 */
function unzip(buf) {
  const entries = new Map();
  if (buf.length < EOCD_MIN) return fail('not_a_zip');
  const eocd = findEocd(buf);
  if (eocd < 0) return fail('not_a_zip');

  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count > IMPORT_LIMITS.MAX_ENTRIES) return fail('too_many_entries');
  if (cdOffset + cdSize > eocd || cdOffset + cdSize > buf.length) {
    return fail('corrupt_central_directory');
  }

  const central = [];
  let p = cdOffset;
  for (let i = 0; i < count; i += 1) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CD_SIG) {
      return fail('corrupt_central_directory');
    }
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const compressedSize = buf.readUInt32LE(p + 20);
    const uncompressedSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    // upper 16 bits of external attrs carry the unix mode (zip spec §4.4.15)
    const externalAttrs = buf.readUInt32LE(p + 38);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    central.push({ name, method, crc, compressedSize, uncompressedSize, externalAttrs, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }

  // One-folder unwrap (G4-FR09): a real OS "Compress folder → .zip" prefixes
  // every member with `FolderName/`. When every member shares exactly one
  // top-level directory prefix, strip it so the flat-name safety rules and
  // the manifest map apply to the unwrapped names. Prefix-only dir entries
  // (`FolderName/`) carry no payload and are ignored. Mixed-root archives
  // (no shared single prefix) keep their raw names and fail the flat-name
  // checks below — we never guess which subtree is the bundle.
  const prefixes = new Set();
  let sharedPrefix = true;
  for (const e of central) {
    const i = e.name.indexOf('/');
    if (i <= 0) {
      sharedPrefix = false; // root-level or leading-slash member → no unwrap
      break;
    }
    prefixes.add(e.name.slice(0, i + 1));
  }
  const members = [];
  if (sharedPrefix && prefixes.size === 1) {
    const prefix = [...prefixes][0];
    for (const e of central) {
      if (e.name !== prefix) {
        e.name = e.name.slice(prefix.length);
        members.push(e);
      }
      // e.name === prefix → prefix-only dir entry, ignored
    }
  } else {
    members.push(...central);
  }

  // Metadata-level bounds before touching payloads.
  const UNIX_S_IFMT = 0o170000;
  const UNIX_S_IFLNK = 0o120000;
  let totalUncompressed = 0;
  for (const e of members) {
    // symlink members are rejected on central-directory metadata alone —
    // the payload is never touched (G4-FR10).
    if (((e.externalAttrs >>> 16) & UNIX_S_IFMT) === UNIX_S_IFLNK) {
      return fail('symlink_entry', { name: e.name });
    }
    if (!isSafeEntryName(e.name)) {
      return fail('unsafe_entry_name', { name: e.name });
    }
    if (entries.has(e.name)) return fail('duplicate_entry', { name: e.name });
    if (e.method !== 0 && e.method !== 8) {
      return fail('unsupported_compression', { name: e.name, method: e.method });
    }
    if (e.uncompressedSize > IMPORT_LIMITS.MAX_ENTRY_BYTES) {
      return fail('entry_too_large', { name: e.name, bytes: e.uncompressedSize });
    }
    totalUncompressed += e.uncompressedSize;
    if (totalUncompressed > IMPORT_LIMITS.MAX_TOTAL_BYTES) {
      return fail('bundle_too_large', { bytes: totalUncompressed });
    }
    entries.set(e.name, null);
  }
  if (
    totalUncompressed > IMPORT_LIMITS.RATIO_FLOOR_BYTES &&
    totalUncompressed > buf.length * IMPORT_LIMITS.MAX_RATIO
  ) {
    return fail('zip_bomb_suspected', {
      uncompressed: totalUncompressed,
      archive_bytes: buf.length,
    });
  }

  // Extraction: local header → data slice → inflate → CRC + size check.
  for (const e of members) {
    const off = e.localOffset;
    if (off + 30 > buf.length || buf.readUInt32LE(off) !== LOCAL_SIG) {
      return fail('corrupt_local_header', { name: e.name });
    }
    const nameLen = buf.readUInt16LE(off + 26);
    const extraLen = buf.readUInt16LE(off + 28);
    const dataStart = off + 30 + nameLen + extraLen;
    if (dataStart + e.compressedSize > buf.length) {
      return fail('corrupt_local_header', { name: e.name });
    }
    const raw = buf.subarray(dataStart, dataStart + e.compressedSize);
    let data;
    if (e.method === 8) {
      try {
        data = zlib.inflateRawSync(raw, { maxOutputLength: e.uncompressedSize });
      } catch {
        return fail('inflate_failed', { name: e.name });
      }
    } else {
      data = Buffer.from(raw);
    }
    if (data.length !== e.uncompressedSize || crc32(data) !== e.crc) {
      return fail('entry_integrity', { name: e.name });
    }
    entries.set(e.name, data);
  }
  return { ok: true, entries };
}

// ---------------------------------------------------------------------------
// Directory input
// ---------------------------------------------------------------------------

// Names the folder's manifest vouches for. Without a readable one the folder is refused later, so nothing is left out.
function listedNames(entries) {
  try {
    const files = JSON.parse(entries.get(MANIFEST_NAME).toString('utf8'))?.files;
    return isPlainObject(files) ? (name) => Object.hasOwn(files, name) : () => true;
  } catch {
    return () => true;
  }
}

async function readBundleDir(dir) {
  const entries = new Map();
  let listing;
  try {
    listing = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch (err) {
    return fail(ioReason(err));
  }
  let total = 0;
  let isListed = null;
  // The manifest goes first: it decides what else is opened.
  const manifestFirst = [...listing].sort((a, b) => Number(b.name === MANIFEST_NAME) - Number(a.name === MANIFEST_NAME));
  for (const dent of manifestFirst) {
    // Only the manifest and what it lists is imported: a support dir may hold
    // user files or a leftover view, which are neither evidence nor a reason to
    // refuse, whatever their size. Unsafe names and non-regular files (symlinks,
    // dirs) are ignored too.
    if (!dent.isFile() || !isSafeEntryName(dent.name)) continue;
    if (dent.name !== MANIFEST_NAME) {
      isListed ??= listedNames(entries);
      if (!isListed(dent.name)) continue;
    }
    const memberPath = path.join(dir, dent.name);
    // W2-B4 (TASK-C91-015): stat before read — a bundle member past the
    // entry cap is rejected on its declared size, not after its bytes are
    // already in memory.
    let st;
    try {
      st = await fs.promises.stat(memberPath);
    } catch (err) {
      return fail(ioReason(err));
    }
    if (st.size > IMPORT_LIMITS.MAX_ENTRY_BYTES) {
      return fail('entry_too_large', { name: dent.name, bytes: st.size });
    }
    let buf;
    try {
      buf = await fs.promises.readFile(memberPath);
    } catch (err) {
      return fail(ioReason(err));
    }
    if (buf.length > IMPORT_LIMITS.MAX_ENTRY_BYTES) {
      return fail('entry_too_large', { name: dent.name, bytes: buf.length });
    }
    total += buf.length;
    if (total > IMPORT_LIMITS.MAX_TOTAL_BYTES) {
      return fail('bundle_too_large', { bytes: total });
    }
    entries.set(dent.name, buf);
  }
  return { ok: true, entries };
}

// ---------------------------------------------------------------------------
// Content checks
// ---------------------------------------------------------------------------

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior)\s+instructions/i,
  /<\s*tool_call\s*>/i,
  /<\/?(system|assistant|user)\s*>/i,
  /```\s*(json|tool|shell|bash)/i,
  /\bSYSTEM\s*:/,
];

function scanInjectionSignals(contents) {
  const signals = [];
  for (const [name, text] of Object.entries(contents)) {
    for (const re of INJECTION_PATTERNS) {
      if (re.test(text)) {
        signals.push({ file: name, pattern: re.source });
      }
    }
  }
  return signals;
}

function parseRecordsJsonl(text, importId) {
  const records = [];
  const bad = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim() === '') continue;
    try {
      const record = JSON.parse(line);
      if (!isPlainObject(record)) throw new Error('not an object');
      record.import_id = importId;
      record.provenance = { file: 'records.jsonl', line: i + 1 };
      records.push(record);
    } catch {
      bad.push(i + 1);
    }
  }
  if (bad.length > 0) {
    return fail('invalid_records_jsonl', { lines: bad });
  }
  return { ok: true, records };
}

/**
 * @param {{ path?: string, buffer?: Buffer }} input
 * @returns {Promise<{ ok: true, bundle: object } | { ok: false, reason: string, details?: object }>}
 */
export async function validateSupportBundle(input = {}) {
  const hasPath = typeof input.path === 'string' && input.path.length > 0;
  const hasBuffer = Buffer.isBuffer(input.buffer);
  if (hasPath === hasBuffer) {
    return fail('invalid_input', { need: 'exactly one of { path } or { buffer }' });
  }

  let entries;
  let provenance;
  let isDir = false;
  if (hasBuffer) {
    // W2-B4 (TASK-C91-015): stdin/pipe-fed bundles arrive as buffers — cap
    // them at the same total bound before unzip work begins.
    if (input.buffer.length > IMPORT_LIMITS.MAX_TOTAL_BYTES) {
      return fail('bundle_too_large', { bytes: input.buffer.length });
    }
    const parsed = unzip(input.buffer);
    if (!parsed.ok) return parsed;
    entries = parsed.entries;
    provenance = { source: 'buffer' };
  } else {
    let st;
    try {
      st = await fs.promises.lstat(input.path);
    } catch (err) {
      return fail(ioReason(err));
    }
    if (st.isSymbolicLink()) return fail('input_symlink');
    if (st.isDirectory()) {
      isDir = true;
      const read = await readBundleDir(input.path);
      if (!read.ok) return read;
      entries = read.entries;
    } else if (st.isFile()) {
      // W2-B4 (TASK-C91-015): bound the archive read by its declared size —
      // an over-cap file is rejected on lstat, not after an unbounded read.
      if (st.size > IMPORT_LIMITS.MAX_TOTAL_BYTES) {
        return fail('bundle_too_large', { bytes: st.size });
      }
      let buf;
      try {
        buf = await fs.promises.readFile(input.path);
      } catch (err) {
        return fail(ioReason(err));
      }
      if (buf.length > IMPORT_LIMITS.MAX_TOTAL_BYTES) {
        return fail('bundle_too_large', { bytes: buf.length });
      }
      const parsed = unzip(buf);
      if (!parsed.ok) return parsed;
      entries = parsed.entries;
    } else {
      return fail('invalid_input');
    }
    provenance = { source: 'path', path: input.path };
  }

  // --- manifest: presence → parse → format/checksum/member verification ---
  const manifestBuf = entries.get(MANIFEST_NAME);
  if (!manifestBuf) return fail('missing_manifest');
  let manifest;
  try {
    manifest = JSON.parse(manifestBuf.toString('utf8'));
  } catch {
    return fail('invalid_manifest');
  }
  // strict member↔manifest parity for archives; directories may hold
  // foreign files (projector ownership rule), so verify listed-only.
  const verified = verifyManifest(manifest, entries, { strict: !isDir });
  if (!verified.ok) return verified;

  // --- file-type allowlist + UTF-8 decode (prose stays inert data) ---
  const contents = {};
  for (const [name, buf] of entries) {
    if (name === MANIFEST_NAME) continue;
    const ext = path.extname(name).toLowerCase();
    if (!IMPORT_LIMITS.ALLOWED_EXTENSIONS.has(ext)) {
      return fail('unsupported_file_type', { name });
    }
    contents[name] = buf.toString('utf8');
  }

  // --- evidence: records.jsonl → research-local IDs + provenance ---
  const importId = `imp-${crypto.randomBytes(8).toString('hex')}`;
  let records = [];
  if (typeof contents['records.jsonl'] === 'string') {
    const parsed = parseRecordsJsonl(contents['records.jsonl'], importId);
    if (!parsed.ok) return parsed;
    records = parsed.records;
  }

  const digests = Object.keys(contents)
    .filter((name) => /^digest-.+\.md$/.test(name))
    .sort()
    .map((name) => ({
      name,
      failed: /failed=[1-9]/.test(contents[name]) || /failed=true/i.test(contents[name]),
    }));

  const proseFiles = Object.keys(contents).filter((name) => name.endsWith('.md'));
  const injectionSignals = scanInjectionSignals(contents);
  const untrustedProse = proseFiles.length > 0;

  const bundle = {
    import_id: importId,
    format: manifest.format,
    manifest,
    coverage: isPlainObject(manifest.coverage) ? manifest.coverage : {},
    caps: isPlainObject(manifest.caps) ? manifest.caps : {},
    records,
    digests,
    contents,
    checksums_verified: true,
    untrusted_prose_present: untrustedProse,
    provenance,
    report: {
      import_id: importId,
      files: Object.keys(contents).length,
      records: records.length,
      untrusted_prose_present: untrustedProse,
      injection_signals: injectionSignals,
      coverage_gaps: Array.isArray(manifest.coverage?.gaps) ? manifest.coverage.gaps : [],
    },
  };
  return { ok: true, bundle };
}
