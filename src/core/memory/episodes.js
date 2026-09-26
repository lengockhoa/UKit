// episodes.js — session episode records from exec-ledgers (SPEC §7b).
//
// One episode per exec-ledger file, keyed (and deduped) by the ledger file
// name. Shared by `ukit memory episode` (single session) and the self-improve
// cycle (backfill every idle ledger), so the record shape has one owner.
//
// Engine-agnostic by construction: the self-improve backfill walks the ledger
// directory instead of trusting a stop event's session id — omp's
// `session_stop` id and the session key its tool events write under can
// differ, and Codex has no stop event at all.

import fs from 'node:fs/promises';
import path from 'node:path';

import { loadRecords } from './storeV2.js';
import { mutateMemory } from './mutateMemory.js';
import { detectProjectContext } from '../../context/detectProjectContext.js';
import { listLedgerFiles, LEDGER_DIR_REL } from '../../diagnostics/ledgerFiles.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// Mirrors execution-ledger.mjs safeSegment — src/ cannot import the runtime
// module, so the segment rule is duplicated deliberately.
export function safeSegment(value) {
  return String(value || 'default')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 96) || 'default';
}

async function readJsonIfExists(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

// Resolution order: explicit session id → most-recent ledger.
export async function resolveLedger(projectRoot, sessionId) {
  const dir = path.join(projectRoot, LEDGER_DIR_REL);
  if (sessionId) {
    const file = `${safeSegment(sessionId)}.json`;
    const ledger = await readJsonIfExists(path.join(dir, file));
    return { ledger, ledgerKey: file };
  }
  const [name] = await listLedgerFiles(dir, 1);
  if (!name) return { ledger: null, ledgerKey: null };
  return { ledger: await readJsonIfExists(path.join(dir, name)), ledgerKey: name };
}

export function episodeText(ledger, sessionId) {
  const write = ledger.writeSucceeded === true ? 'writeOk' : 'writeFail';
  const verify = ledger.verificationAttempted !== true
    ? 'not-run'
    : ledger.verificationSucceeded === true ? 'ok' : 'fail';
  const receipts = Array.isArray(ledger.receipts) ? ledger.receipts : [];
  const lastReceipt = receipts.length > 0 ? receipts[receipts.length - 1] : null;
  const lastCommand = lastReceipt
    ? String(lastReceipt?.command ?? '').split('\n')[0].trim() || 'n/a'
    : 'n/a';
  const text = `Session ${sessionId}: ${write}, verify=${verify}, `
    + `${receipts.length} receipts, last command ${lastCommand}`;
  return text.slice(0, 300);
}

function ledgerSessionId(ledger, ledgerKey) {
  return ledger.sessionId ?? ledger.sessionKey
    ?? (ledgerKey ? ledgerKey.replace(/\.json$/, '') : 'unknown');
}

// Writes one episode for `ledger`. Returns
//   { status: 'recorded', id, sessionId } | { status: 'duplicate' }
//   | { status: 'rejected', result } | { status: 'failed', reason }.
// `existingKeys` (Set of ledgerKeys already recorded) skips the store read
// when the caller batches.
export async function writeEpisode(projectRoot, {
  ledger,
  ledgerKey,
  config,
  homeDir,
  projectId,
  existingKeys,
} = {}) {
  const sessionId = ledgerSessionId(ledger, ledgerKey);
  const keys = existingKeys ?? new Set(
    (await loadRecords(projectRoot, { homeDir })).map((r) => r.meta?.ledgerKey).filter(Boolean),
  );
  if (keys.has(ledgerKey)) return { status: 'duplicate' };

  const ttlDays = Number(config?.memoryV2?.episodeTtlDays) || 90;
  const resolvedProjectId = projectId
    ?? (await detectProjectContext(projectRoot, { homeDir })).project.name;
  // FR-023: the ledger key is the idempotency key — a rerun is a journal
  // 'duplicate' even when the meta.ledgerKey fast path above is bypassed.
  const res = await mutateMemory(
    { kind: 'project', projectRoot, homeDir },
    {
      op: 'add',
      idempotencyKey: ledgerKey,
      payload: {
        type: 'episode',
        scope: 'session',
        text: episodeText(ledger, sessionId),
        provenance: 'exec-ledger',
        confidence: 0.6,
        createdBy: 'episode-hook',
        projectId: resolvedProjectId,
        validUntil: Date.now() + ttlDays * DAY_MS,
        meta: { sessionId, ledgerKey },
      },
    },
  );
  if (res.status === 'duplicate') return { status: 'duplicate' };
  if (res.status === 'rejected') return { status: 'rejected', result: res };
  if (res.status !== 'ok') {
    return { status: 'failed', reason: `${res.status}${res.reason ? ` — ${res.reason}` : ''}` };
  }
  keys.add(ledgerKey);
  return { status: 'recorded', id: res.record.id, sessionId };
}

// Backfills an episode for every ledger that has been idle for `idleMs`
// (so a live session is never summarized mid-flight) and has none yet.
// Bounded by `limit` newest ledgers; never throws.
export async function backfillEpisodes(projectRoot, {
  config,
  homeDir,
  idleMs = 10 * 60 * 1000,
  limit = 50,
  now = Date.now(),
} = {}) {
  const summary = { scanned: 0, recorded: 0, skipped: 0, failed: 0 };
  try {
    if (config?.memoryV2?.enabled === false || config?.learning?.episodes?.autoWrite === false) {
      return { ...summary, reason: 'disabled' };
    }
    const dir = path.join(projectRoot, LEDGER_DIR_REL);
    const names = await listLedgerFiles(dir, limit);
    if (names.length === 0) return summary;
    const existingKeys = new Set(
      (await loadRecords(projectRoot, { homeDir })).map((r) => r.meta?.ledgerKey).filter(Boolean),
    );
    const projectId = (await detectProjectContext(projectRoot, { homeDir })).project.name;
    for (const name of names) {
      summary.scanned += 1;
      if (existingKeys.has(name)) { summary.skipped += 1; continue; }
      let stat;
      try { stat = await fs.stat(path.join(dir, name)); } catch { summary.skipped += 1; continue; }
      if (now - stat.mtimeMs < idleMs) { summary.skipped += 1; continue; }
      const ledger = await readJsonIfExists(path.join(dir, name));
      const receipts = Array.isArray(ledger?.receipts) ? ledger.receipts.length : 0;
      if (!ledger || (receipts === 0 && ledger.writeSucceeded !== true)) {
        summary.skipped += 1;
        continue;
      }
      const res = await writeEpisode(projectRoot, {
        ledger, ledgerKey: name, config, homeDir, projectId, existingKeys,
      });
      if (res.status === 'recorded') summary.recorded += 1;
      else if (res.status === 'duplicate') summary.skipped += 1;
      else summary.failed += 1;
    }
  } catch (error) {
    return { ...summary, reason: error?.message ?? String(error) };
  }
  return summary;
}
