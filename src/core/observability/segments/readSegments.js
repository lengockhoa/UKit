/**
 * readSegments.js (TASK-006, SPEC §5 DF-FR05 / §8)
 *
 * Typed reader over the append-only JSONL segment store.
 *
 *   readSegments(root, { fromInclusive?, limit?, ioTimeoutMs?, zlib?, readOnly? })
 *     → AsyncIterable<record> with attached:
 *         .coverage → { expired_segments, quarantined_segments, corrupt_lines,
 *                       partial_tail_bytes, cursor_missed, degraded[] }
 *         .ok       → boolean (false when any degraded entry was recorded)
 *
 * Read order is deterministic and never wall-clock based: sealed segments in
 * sealed_seq order, then the active segment. `fromInclusive` is a record_id
 * cursor — iteration starts at the first retained record with that id; when
 * the cursor is not found in retained data, all retained records are yielded
 * and coverage.cursor_missed = true (no claim of reproducibility over expired
 * data). `limit` caps yielded records.
 *
 * Integrity: every sealed segment's sha256 is verified against its meta
 * sidecar before a single row is served; a mismatch or missing meta sends the
 * segment to quarantine/ — corrupt data is never falsified into the stream.
 * The one exception is a segment with no readable meta whose seq claim is
 * fresh: its sealer is still between the rename and the meta commit, so it is
 * skipped ('seal_in_progress') and judged by a later read.
 * seg-*.jsonl.zst payloads are decoded via zlib.zstdDecompressSync after the
 * checksum passes (checksum covers the stored bytes); a decode failure is
 * quarantined like a corrupt .jsonl, and a missing decoder on old Node
 * degrades 'zstd_unavailable' instead of throwing.
 * A partial tail row in the active segment (hard-kill artifact) is skipped
 * and counted, never parsed. Symlinked or foreign-named files are never
 * followed or read.
 *
 * Read-only mode (`readOnly: true`, strict boolean): the reader never mutates
 * the store — corrupt sealed segments (checksum mismatch, missing meta, failed
 * decode) are skipped and reported with `checksum_mismatch_unquarantined` /
 * `decode_failed_unquarantined` degraded entries plus a
 * `coverage.unquarantined_segments` counter (that key exists only in
 * read-only mode) instead of being quarantined. Non-boolean values are
 * treated as false. Default mode is unchanged and still quarantines.
 */

import fs from 'node:fs';
import path from 'node:path';

import { validateSemanticRecord } from '../schema/validate.js';
import { quarantineSegment } from './recovery.js';
import {
  DEFAULT_IO_TIMEOUT_MS,
  ioReason,
  listSegments,
  metaPathFor,
  readState,
  resolveRoot,
  sha256Buffer,
  withTimeout,
  zlibOf,
} from './internal.js';

// How long after the seq claim a meta-less segment still counts as being sealed
// (every sealer step is IO bounded well below this).
const SEAL_GRACE_MS = 60 * 1000;

async function sealInProgress(root, name, timeoutMs) {
  const seq = /^seg-(\d+)-/.exec(name)?.[1];
  try {
    const claim = await withTimeout(fs.promises.lstat(path.join(root, `seg-${seq}.claim`)), timeoutMs);
    return Math.abs(Date.now() - claim.mtimeMs) < SEAL_GRACE_MS;
  } catch {
    return false;
  }
}

export function readSegments(root, opts = {}) {
  const timeoutMs = Number.isFinite(opts.ioTimeoutMs) ? opts.ioTimeoutMs : DEFAULT_IO_TIMEOUT_MS;
  const fromInclusive = typeof opts.fromInclusive === 'string' ? opts.fromInclusive : null;
  const limit = Number.isInteger(opts.limit) && opts.limit >= 0 ? opts.limit : null;
  // Strict boolean gate: truthy non-boolean values ('yes', 1) must NOT enable
  // read-only mode — the caller opted into quarantine-free reads explicitly.
  const readOnly = opts.readOnly === true;

  const coverage = {
    expired_segments: 0,
    quarantined_segments: 0,
    corrupt_lines: 0,
    partial_tail_bytes: 0,
    cursor_missed: false,
    degraded: [],
  };
  if (readOnly) coverage.unquarantined_segments = 0;
  const degrade = (reason, file) => {
    coverage.degraded.push({ reason, file });
  };

  async function* iterate() {
    const resolved = await resolveRoot(root, timeoutMs);
    if (!resolved.ok) {
      degrade(resolved.reason, String(root));
      return;
    }
    if (!resolved.exists) return; // empty store → empty stream, still ok

    const state = await readState(resolved.root, timeoutMs);
    coverage.expired_segments = state.expired_segments || 0;

    const listing = await listSegments(resolved.root, timeoutMs);
    if (!listing.ok) {
      degrade(listing.reason, resolved.root);
      return;
    }
    for (const skipped of listing.skipped) {
      degrade(skipped.reason, skipped.name);
    }

    let yielded = 0;
    let cursorPending = fromInclusive !== null;
    // Records scanned while the cursor is still pending. If the cursor is
    // found the buffer is discarded (records before it are not yielded); if
    // the scan ends with the cursor unfound, the buffer IS the retained set
    // and is flushed so consumers still get every retained record.
    let pending = cursorPending ? [] : null;

    const emit = (record) => {
      if (cursorPending) {
        if (record.record_id !== fromInclusive) {
          pending.push(record);
          return null;
        }
        cursorPending = false;
        pending = null;
      }
      return record;
    };

    // Sealed segments: verify checksum BEFORE serving a single row.
    for (const seg of listing.sealed) {
      if (limit !== null && yielded >= limit) return;
      let meta = null;
      try {
        meta = JSON.parse(
          await withTimeout(fs.promises.readFile(metaPathFor(seg.path), 'utf8'), timeoutMs),
        );
      } catch {
        meta = null;
      }
      let buf = null;
      try {
        buf = await withTimeout(fs.promises.readFile(seg.path), timeoutMs);
      } catch (err) {
        degrade(ioReason(err), seg.name);
        continue;
      }
      const checksumOk =
        meta && typeof meta.checksum === 'string' && meta.checksum === sha256Buffer(buf);
      if (!checksumOk) {
        if (readOnly) {
          coverage.unquarantined_segments += 1;
          degrade('checksum_mismatch_unquarantined', seg.name);
          continue;
        }
        if (!meta && await sealInProgress(resolved.root, seg.name, timeoutMs)) {
          degrade('seal_in_progress', seg.name);
          continue;
        }
        const q = await quarantineSegment(resolved.root, seg.name, 'checksum_mismatch', {
          ioTimeoutMs: timeoutMs,
        });
        if (q.ok) {
          coverage.quarantined_segments += 1;
          degrade('checksum_mismatch_quarantined', seg.name);
        } else {
          degrade(`quarantine_failed:${q.reason}`, seg.name);
        }
        continue;
      }
      if (seg.compressed) {
        const decompress = zlibOf(opts).zstdDecompressSync;
        let decoded = null;
        if (typeof decompress !== 'function') {
          // Old Node can't decode — degrade typed, never claim the records.
          degrade('zstd_unavailable', seg.name);
          continue;
        }
        try {
          decoded = decompress(buf);
        } catch {
          decoded = null;
        }
        if (decoded === null || decoded.length === 0) {
          // Stored bytes verified but not a valid/non-empty zstd stream →
          // corrupt like a bad .jsonl: quarantine, never falsify rows.
          if (readOnly) {
            coverage.unquarantined_segments += 1;
            degrade('decode_failed_unquarantined', seg.name);
            continue;
          }
          const q = await quarantineSegment(resolved.root, seg.name, 'decode_failed', {
            ioTimeoutMs: timeoutMs,
          });
          if (q.ok) {
            coverage.quarantined_segments += 1;
            degrade('decode_failed_quarantined', seg.name);
          } else {
            degrade(`quarantine_failed:${q.reason}`, seg.name);
          }
          continue;
        }
        buf = decoded;
      }
      const text = buf.toString('utf8');
      const complete = text.endsWith('\n') ? text.slice(0, -1) : text;
      for (const line of complete.split('\n')) {
        if (limit !== null && yielded >= limit) return;
        if (line.length === 0) continue;
        let record;
        try {
          record = JSON.parse(line);
        } catch {
          coverage.corrupt_lines += 1;
          continue;
        }
        if (!validateSemanticRecord(record).ok) {
          coverage.corrupt_lines += 1;
          continue;
        }
        const out = emit(record);
        if (out) {
          yielded += 1;
          yield out;
        }
      }
    }

    // Active segment: no checksum (still open); a partial tail row is a
    // hard-kill artifact — skipped and counted, never parsed.
    if (listing.active && (limit === null || yielded < limit)) {
      let buf;
      try {
        buf = await withTimeout(fs.promises.readFile(listing.active.path), timeoutMs);
      } catch (err) {
        degrade(ioReason(err), 'active.jsonl');
        buf = null;
      }
      if (buf) {
        const text = buf.toString('utf8');
        const endsComplete = text.length === 0 || text.endsWith('\n');
        const body = endsComplete ? text.slice(0, -1) : text.slice(0, text.lastIndexOf('\n') + 1);
        if (!endsComplete) {
          coverage.partial_tail_bytes += buf.length - (text.lastIndexOf('\n') + 1);
        }
        for (const line of body.split('\n')) {
          if (limit !== null && yielded >= limit) return;
          if (line.length === 0) continue;
          let record;
          try {
            record = JSON.parse(line);
          } catch {
            coverage.corrupt_lines += 1;
            continue;
          }
          if (!validateSemanticRecord(record).ok) {
            coverage.corrupt_lines += 1;
            continue;
          }
          const out = emit(record);
          if (out) {
            yielded += 1;
            yield out;
          }
        }
      }
    }
    if (cursorPending) {
      coverage.cursor_missed = true;
      for (const record of pending) {
        if (limit !== null && yielded >= limit) break;
        yielded += 1;
        yield record;
      }
    }
  }

  const iterable = {
    coverage,
    get ok() {
      return coverage.degraded.length === 0;
    },
    [Symbol.asyncIterator]() {
      return iterate();
    },
  };
  return iterable;
}
