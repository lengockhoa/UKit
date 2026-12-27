// Route-outcome join (SPEC §4, SI-102): joins route-audit.json entries —
// plus rows spilled past the ring cap to route-audit.segments.jsonl (BL-004) —
// to per-request exec-ledger ledgers on requestKey and aggregates outcome stats
// per executionMode / taskType. Read-only; never throws.

import fs from 'node:fs/promises';
import path from 'node:path';
import { listLedgerFiles } from './ledgerFiles.js';

const UNCLASSIFIED = '(unclassified)';

function zeroedResult(extra = {}) {
  return {
    generatedAt: new Date().toISOString(),
    ledgersScanned: 0,
    auditRowsScanned: 0,
    joined: 0,
    byMode: {},
    byTaskType: {},
    // BL-019 (SPEC FR-001): additive per-(mode,tier) success-rate buckets —
    // "<mode>|<tier>" keys beside byMode/byTaskType — plus the row-level join
    // for deriveTierStats (the measured tier map consumes it).
    byModeTier: {},
    joinedRows: [],
    joinCoverage: 0,
    ...extra,
  };
}

function emptyBucket() {
  return {
    routes: 0,
    joined: 0,
    writeOk: 0,
    writeFail: 0,
    verifyAttempted: 0,
    verifyOk: 0,
    verifyFail: 0,
    rescue: 0,
    stalled: 0,
  };
}

async function readJson(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

// BL-004: evicted ring rows spill to this append-only JSONL sidecar — same row
// shape as ring entries; malformed lines are skipped like parseSidecarLines.
const SEGMENTS_REL = 'route-audit.segments.jsonl';

// C92-H-05: the sidecar is append-only with no writer-side cap, so the readers
// bound consumption instead — at most the newest SEGMENTS_MAX_BYTES tail. Same
// 256 KiB as RETRIEVER_LANES_MAX_BYTES (src/core/codeintel/retriever.js:273),
// the sibling JSONL budget. A mid-slice read starts on a partial line — the
// first fragment is dropped, mirroring the truncated-tail tolerance below.
// Keeping the tail (not the head) is load-bearing: a head-anchored read would
// report year-old routing accuracy as current.
export const SEGMENTS_MAX_BYTES = 256 * 1024;

async function readJsonLines(filePath) {
  const rows = [];
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile() || stat.size <= 0) {
      return rows;
    }
    let raw;
    if (stat.size <= SEGMENTS_MAX_BYTES) {
      raw = await fs.readFile(filePath, 'utf8');
    } else {
      // Tail-anchored read: newest bytes only, so cost stays flat no matter
      // how old the sidecar gets.
      const handle = await fs.open(filePath, 'r');
      let bytesRead = 0;
      const buffer = Buffer.allocUnsafe(SEGMENTS_MAX_BYTES);
      try {
        ({ bytesRead } = await handle.read(buffer, 0, SEGMENTS_MAX_BYTES, stat.size - SEGMENTS_MAX_BYTES));
      } finally {
        await handle.close().catch(() => {});
      }
      raw = buffer.toString('utf8', 0, bytesRead);
    }
    const lines = raw.split('\n');
    if (stat.size > SEGMENTS_MAX_BYTES) {
      // First line of a byte-offset slice is a fragment — always drop it.
      lines.shift();
    }
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const item = JSON.parse(line);
        if (item && typeof item === 'object' && !Array.isArray(item)) rows.push(item);
      } catch {
        // skip malformed segment lines (incl. a truncated tail mid-append)
      }
    }
  } catch {
    // missing/unreadable sidecar → no spilled rows
  }
  return rows;
}

function bump(bucket, ledger, auditEntry) {
  bucket.joined += 1;
  if (ledger.writeSucceeded === true) bucket.writeOk += 1;
  else if (ledger.writeAttempted === true) bucket.writeFail += 1;
  if (ledger.verificationAttempted === true) bucket.verifyAttempted += 1;
  if (ledger.verificationSucceeded === true) bucket.verifyOk += 1;
  if (ledger.verificationFailed === true) bucket.verifyFail += 1;
  if (auditEntry.rescueMode != null) bucket.rescue += 1;
  if ((auditEntry.repeatCount ?? 0) >= 2 && ledger.writeSucceeded !== true) {
    bucket.stalled += 1;
  }
}

export async function collectRouteOutcomes(projectRoot, { limitLedgers = 500 } = {}) {
  try {
    const cacheDir = path.join(projectRoot, '.ukit', 'storage', 'cache');
    // BL-004: rows evicted past the 40-entry ring cap spill to the segments
    // sidecar — they must still reach the join or coverage silently decays.
    // Field #8: the sidecar rotates to `.1` past its size cap — older generation first.
    const segmentEntries = [
      ...await readJsonLines(path.join(cacheDir, `${SEGMENTS_REL}.1`)),
      ...await readJsonLines(path.join(cacheDir, SEGMENTS_REL)),
    ];
    const auditDoc = await readJson(path.join(cacheDir, 'route-audit.json'));
    const auditEntries = Array.isArray(auditDoc?.entries) ? auditDoc.entries : [];

    const ledgerDir = path.join(cacheDir, 'exec-ledger');
    const ledgerFiles = await listLedgerFiles(ledgerDir, limitLedgers);
    const ledgers = [];
    for (const name of ledgerFiles) {
      const doc = await readJson(path.join(ledgerDir, name));
      if (doc && typeof doc === 'object') ledgers.push(doc);
    }

    const result = zeroedResult();
    result.ledgersScanned = ledgers.length;
    result.auditRowsScanned = auditEntries.length + segmentEntries.length;

    const auditByKey = new Map();
    // Dedupe on requestKey, newest wins — last `set` wins, so scan oldest→
    // newest: segments are appended oldest→newest (forward), the ring is
    // stored newest-first (reverse it), and ring rows always post-date
    // their spilled twins so the ring is scanned last.
    for (const entry of segmentEntries) {
      if (entry && typeof entry.requestKey === 'string' && entry.requestKey) {
        auditByKey.set(entry.requestKey, entry);
      }
    }
    for (let i = auditEntries.length - 1; i >= 0; i -= 1) {
      const entry = auditEntries[i];
      if (entry && typeof entry.requestKey === 'string' && entry.requestKey) {
        auditByKey.set(entry.requestKey, entry);
      }
    }
    const ledgerKeys = new Set();
    // C92-H-05: keyed Map replaces the per-row ledgers.find — O(ledgers) once
    // instead of O(rows × ledgers) inside the join loop (mirrors
    // skillAccuracy.js's ledgerByKey).
    const ledgerByKey = new Map();
    for (const ledger of ledgers) {
      if (ledger && typeof ledger.requestKey === 'string' && ledger.requestKey) {
        ledgerKeys.add(ledger.requestKey);
        // the files come newest first: of two ledgers for one request the newest counts
        if (!ledgerByKey.has(ledger.requestKey)) ledgerByKey.set(ledger.requestKey, ledger);
      }
    }

    for (const entry of auditByKey.values()) {
      const modeKey = entry.executionMode ?? UNCLASSIFIED;
      const taskKey = entry.taskType ?? UNCLASSIFIED;
      const modeBucket = result.byMode[modeKey] ??= emptyBucket();
      const taskBucket = result.byTaskType[taskKey] ??= emptyBucket();
      const modeTierBucket = result.byModeTier[`${modeKey}|${entry.modelTier ?? UNCLASSIFIED}`]
        ??= emptyBucket();
      modeBucket.routes += 1;
      taskBucket.routes += 1;
      modeTierBucket.routes += 1;
      const ledger = ledgerByKey.get(entry.requestKey);
      if (!ledger) continue;
      result.joined += 1;
      result.joinedRows.push({ audit: entry, ledger });
      bump(modeBucket, ledger, entry);
      bump(taskBucket, ledger, entry);
      bump(modeTierBucket, ledger, entry);
    }

    result.unmatchedAudit = auditByKey.size - result.joined;
    const matchedLedgerKeys = new Set(
      ledgers
        .filter((ledger) => auditByKey.has(ledger?.requestKey))
        .map((ledger) => ledger.requestKey),
    );
    result.unmatchedLedger = ledgerKeys.size - matchedLedgerKeys.size;
    result.joinCoverage = result.joined / Math.max(1, auditByKey.size);
    return result;
  } catch (error) {
    return zeroedResult({ error: error?.message ?? String(error) });
  }
}
