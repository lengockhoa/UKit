// dispatch-record.mjs — bounded append-only record of worker/handoff lane REQUESTS (v4 M2 S2).
// A row is written when routing emits tierLane.instruction. It stores what was requested
// (tier/lane/effort/contract) and, when the host transcript evidences it, the observed model —
// never inferred from an alias. Same posture as route-audit.segments.jsonl: JSONL, one atomic
// appendFile per row, one rotated generation (`<file>.1`), advisory (never throws).
// Async fs only: the skill-router.sh node block forbids sync fs.
import fsp from 'node:fs/promises';
import path from 'node:path';

export const DISPATCH_RECORD_MAX_BYTES = 1024 * 1024;

export function dispatchRecordPath(root) {
  return path.join(root, '.ukit', 'storage', 'cache', 'dispatch-records.jsonl');
}

const str = (v, n = 120) => (typeof v === 'string' && v ? v.slice(0, n) : null);

// Pure: null unless the route asks for a worker/handoff lane (tierLane.instruction set).
export function buildDispatchRecord(routeSummary = null, { requestKey = null, now = Date.now() } = {}) {
  const lane = routeSummary?.tierLane;
  if (!lane || typeof lane !== 'object' || !lane.instruction) return null;
  return {
    ts: now,
    kind: 'dispatch',
    requestKey: str(requestKey, 200),
    contract: str(routeSummary.executionMode),
    lane: lane.mainTier === 'smart' ? 'dispatch-worker' : 'handoff',
    requestedTier: str(lane.tier, 40),
    requestedEffort: str(lane.effort, 40),
    mainTier: str(lane.mainTier, 40),
    observedModel: str(routeSummary.historySignals?.observedModel),
  };
}

// Later evidence for an earlier dispatch: joins on requestKey, never rewrites the original row.
export function buildObservedRecord({ requestKey = null, observedModel = null, agentId = null, now = Date.now() } = {}) {
  const model = str(observedModel);
  if (!model || !requestKey) return null;
  const row = { ts: now, kind: 'observed', requestKey: str(requestKey, 200), observedModel: model };
  if (str(agentId, 80)) row.agentId = str(agentId, 80);
  return row;
}

// Worker's own subagent transcript: <session>.jsonl -> <session>/subagents/agent-<id>.jsonl.
export function subagentTranscriptPath(parentTranscriptPath, agentId) {
  if (typeof parentTranscriptPath !== 'string' || !parentTranscriptPath) return null;
  if (typeof agentId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(agentId)) return null;
  return path.join(parentTranscriptPath.replace(/\.jsonl$/, ''), 'subagents', `agent-${agentId}.jsonl`);
}

// Completion of a worker: record ITS served model (last non-synthetic assistant message.model in
// its own transcript, via the bounded extractor). Missing/unreadable transcript -> 'UNKNOWN';
// the parent session's model is never used. Advisory: never throws. No Stop-family hook involved.
export async function recordWorkerObservedModel(root, { requestKey = null, parentTranscriptPath = null, agentId = null, now = Date.now() } = {}) {
  try {
    if (!root || !requestKey) return false;
    const transcriptPath = subagentTranscriptPath(parentTranscriptPath, agentId);
    let model = null;
    if (transcriptPath) {
      const { extractHistorySignalsAsync } = await import('../index/session-history-extractor.mjs');
      model = (await extractHistorySignalsAsync({ transcriptPath }))?.observedModel || null;
    }
    return appendDispatchRecord(root, buildObservedRecord({ requestKey, observedModel: model || 'UNKNOWN', agentId, now }));
  } catch {
    return false;
  }
}

export async function appendDispatchRecord(root, record, maxBytes = DISPATCH_RECORD_MAX_BYTES) {
  if (!root || !record || typeof record !== 'object') return false;
  const target = dispatchRecordPath(root);
  try {
    await fsp.mkdir(path.dirname(target), { recursive: true });
    try {
      if ((await fsp.stat(target)).size >= maxBytes) await fsp.rename(target, `${target}.1`);
    } catch { /* missing file or lost rotation race: append anyway */ }
    // A crash can leave the last line unterminated: end it, or this record is glued to it and lost.
    const handle = await fsp.open(target, 'a+');
    try {
      const { size } = await handle.stat();
      const last = Buffer.alloc(1);
      const torn = size > 0 && (await handle.read(last, 0, 1, size - 1)).bytesRead === 1 && last[0] !== 10;
      await handle.write(`${torn ? '\n' : ''}${JSON.stringify(record)}\n`);
    } finally {
      await handle.close();
    }
    return true;
  } catch {
    return false;
  }
}

// Reader: `.1` generation then current; malformed lines skipped; `observed` rows fold onto
// the latest dispatch with the same requestKey.
export async function readDispatchRecords(root) {
  const target = dispatchRecordPath(root);
  const rows = [];
  for (const file of [`${target}.1`, target]) {
    let raw = '';
    try { raw = await fsp.readFile(file, 'utf8'); } catch { continue; }
    for (const line of raw.split('\n')) {
      if (!line) continue;
      try { rows.push(JSON.parse(line)); } catch { /* skip */ }
    }
  }
  const out = [];
  for (const row of rows) {
    if (row?.kind === 'observed') {
      for (let i = out.length - 1; i >= 0; i--) {
        if (out[i].requestKey === row.requestKey) { out[i] = { ...out[i], observedModel: row.observedModel }; break; }
      }
    } else if (row?.kind === 'dispatch') out.push(row);
  }
  return out;
}

// Audit-row adapter: the route-audit row already carries the requested side
// (orchestration.*, executionMode, requestKey), so route-task.mjs and skill-router.sh persist
// the dispatch record from the same row they audit — one shape, two surfaces.
export function dispatchRecordFromAuditEntry(entry = null) {
  const o = entry?.orchestration;
  if (!o || typeof o !== 'object' || !o.lane || o.lane === 'inline') return null;
  return {
    ts: Number.isFinite(entry.ts) ? entry.ts : Date.now(),
    kind: 'dispatch',
    requestKey: str(entry.requestKey, 200),
    contract: str(entry.executionMode),
    lane: str(o.lane, 40),
    requestedTier: str(o.requestedTier, 40),
    requestedEffort: str(o.requestedEffort, 40),
    mainTier: str(o.mainTier, 40),
    observedModel: o.effectiveModel && o.effectiveModel !== 'UNKNOWN' ? str(o.effectiveModel) : null,
  };
}

// Audit file lives at <root>/.ukit/storage/cache/route-audit.json.
export async function recordDispatchFromAudit(auditFilePath, entry) {
  const record = dispatchRecordFromAuditEntry(entry);
  if (!record) return false;
  return appendDispatchRecord(path.resolve(path.dirname(auditFilePath), '..', '..', '..'), record);
}
