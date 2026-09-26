/**
 * recovery.js (TASK-006, SPEC §5 DF-FR05)
 *
 * Partial-tail recovery and corrupt-segment quarantine for the append-only
 * JSONL segment store.
 *
 *   recoverTail(segmentPath, opts?)
 *     → { ok: true, recovered, droppedBytes, droppedLines }
 *     | { ok: false, reason }
 *
 *   quarantineSegment(root, segmentName, reason)
 *     → { ok: true } | { ok: false, reason }
 *
 * Recovery never fabricates data: a truncated tail is dropped, the complete
 * prefix is preserved byte-for-byte, the segment is marked `recovered: true`
 * in its sidecar meta, and any existing checksum is recomputed over the
 * truncated bytes (never carried over from the pre-truncation file).
 */

import fs from 'node:fs';
import path from 'node:path';

import {
  DEFAULT_IO_TIMEOUT_MS,
  QUARANTINE_DIR,
  ioReason,
  metaPathFor,
  resolveFileInDir,
  sha256Buffer,
  withTimeout,
} from './internal.js';

/**
 * Move a corrupt sealed segment (.jsonl or .jsonl.zst, and its meta sidecar)
 * into `quarantine/`.
 * The segment is never deleted and never silently repaired — it is preserved
 * for inspection outside the live read path.
 */
export async function quarantineSegment(root, segmentName, reason, opts = {}) {
  const timeoutMs = Number.isFinite(opts.ioTimeoutMs) ? opts.ioTimeoutMs : DEFAULT_IO_TIMEOUT_MS;
  const base = path.basename(String(segmentName));
  if (base !== segmentName || !(base.endsWith('.jsonl') || base.endsWith('.jsonl.zst'))) {
    return { ok: false, reason: 'unsafe_path' };
  }
  const quarantineDir = path.join(root, QUARANTINE_DIR);
  try {
    await withTimeout(fs.promises.mkdir(quarantineDir, { recursive: true }), timeoutMs);
    const from = path.join(root, base);
    let to = path.join(quarantineDir, base);
    try {
      await withTimeout(fs.promises.lstat(to), timeoutMs);
      to = path.join(quarantineDir, `${base}.${Date.now()}.corrupt`);
    } catch {
      // Free name — keep the original filename for inspectability.
    }
    await withTimeout(fs.promises.rename(from, to), timeoutMs);
    const metaFrom = metaPathFor(from);
    try {
      await withTimeout(fs.promises.rename(metaFrom, `${to}.meta.json`), timeoutMs);
    } catch {
      // Missing meta is expected for some corruption modes — not fatal.
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: ioReason(err) };
  }
}

/**
 * Drop a partial tail row (hard-kill artifact) from a JSONL segment.
 * The file must end in '\n' to be considered complete; anything after the
 * last newline is uncommitted and removed. The complete prefix is preserved
 * exactly — recovery never rewrites surviving rows.
 */
export async function recoverTail(segmentPath, opts = {}) {
  const timeoutMs = Number.isFinite(opts.ioTimeoutMs) ? opts.ioTimeoutMs : DEFAULT_IO_TIMEOUT_MS;
  const resolved = await resolveFileInDir(segmentPath, timeoutMs);
  if (!resolved.ok) return { ok: false, reason: resolved.reason };

  let buf;
  try {
    buf = await withTimeout(fs.promises.readFile(resolved.path), timeoutMs);
  } catch (err) {
    return { ok: false, reason: ioReason(err) };
  }
  if (buf.length === 0) {
    return { ok: true, recovered: false, droppedBytes: 0, droppedLines: 0 };
  }
  if (buf[buf.length - 1] === 0x0a) {
    return { ok: true, recovered: false, droppedBytes: 0, droppedLines: 0 };
  }

  const lastNl = buf.lastIndexOf(0x0a);
  const keep = lastNl + 1; // 0 when the whole file is one partial row
  const dropped = buf.subarray(keep);
  const droppedLines = dropped.toString('utf8').split('\n').filter((s) => s.length > 0).length;
  try {
    await withTimeout(fs.promises.truncate(resolved.path, keep), timeoutMs);
  } catch (err) {
    return { ok: false, reason: ioReason(err) };
  }

  // Mark recovery in the sidecar meta. If a checksum exists it is recomputed
  // over the truncated bytes — a stale checksum would falsify the segment.
  const metaPath = metaPathFor(resolved.path);
  let meta = {};
  try {
    meta = JSON.parse(await withTimeout(fs.promises.readFile(metaPath, 'utf8'), timeoutMs));
  } catch {
    meta = {};
  }
  meta.recovered = true;
  meta.recovered_dropped_bytes = dropped.length;
  if (typeof meta.checksum === 'string') {
    meta.checksum = sha256Buffer(buf.subarray(0, keep));
  }
  try {
    await withTimeout(fs.promises.writeFile(metaPath, JSON.stringify(meta, null, 2)), timeoutMs);
  } catch (err) {
    return { ok: false, reason: ioReason(err) };
  }

  return { ok: true, recovered: true, droppedBytes: dropped.length, droppedLines };
}
