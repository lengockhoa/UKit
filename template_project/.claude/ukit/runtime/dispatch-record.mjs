// dispatch-record.mjs — bounded append-only record of worker/handoff lane REQUESTS (v4 M2 S2).
// A row is written when routing emits tierLane.instruction. It stores what was requested
// (tier/lane/effort/contract) and, when the host transcript evidences it, the observed model —
// never inferred from an alias. Same posture as route-audit.segments.jsonl: JSONL, one atomic
// appendFile per row, one rotated generation (`<file>.1`), advisory (never throws).
// Async fs only: the skill-router.sh node block forbids sync fs.
import crypto from 'node:crypto';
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

// Tail of a worker transcript -> its LAST assistant message with text and a non-synthetic model.
export async function readWorkerFinalMessage(transcriptPath, { maxBytes = 512 * 1024 } = {}) {
  try {
    if (typeof transcriptPath !== 'string' || !transcriptPath) return null;
    const handle = await fsp.open(transcriptPath, 'r');
    let raw;
    let partial = false;
    try {
      const { size } = await handle.stat();
      const len = Math.min(size, maxBytes);
      partial = size > len;
      const buf = Buffer.alloc(len);
      const { bytesRead } = await handle.read(buf, 0, len, size - len);
      raw = buf.subarray(0, bytesRead).toString('utf8');
    } finally {
      await handle.close();
    }
    const lines = raw.split('\n');
    if (partial) lines.shift(); // first line of a tail read may be cut mid-record
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i]) continue;
      let row;
      try { row = JSON.parse(lines[i]); } catch { continue; }
      const msg = row?.message;
      if (row?.type !== 'assistant' || !msg) continue;
      const model = typeof msg.model === 'string' ? msg.model : '';
      if (!model || model === '<synthetic>') continue;
      const text = typeof msg.content === 'string'
        ? msg.content
        : Array.isArray(msg.content)
          ? msg.content.filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('')
          : '';
      if (!text) continue;
      return {
        uuid: typeof row.uuid === 'string' ? row.uuid : null,
        model,
        text,
        contentSha256: crypto.createHash('sha256').update(text).digest('hex'),
      };
    }
    return null;
  } catch {
    return null;
  }
}

// `Final verdict: X` (release review) or `VERDICT: X` (code-reviewer agent, incl. its snake_case self-report).
const VERDICT_LINE = /^\s*(?:\*\*)?(?:Final verdict|VERDICT)(?::\*\*|\*\*:|:)\s*(?:\*\*|`)?(APPROVED-WITH-MINOR|APPROVED_MINOR|APPROVED|CHANGES-REQUESTED|CHANGES_REQUESTED|CRITICAL_BLOCK|CRITICAL)(?:\*\*|`)?\s*\.?\s*$/i;
const VERDICT_LABEL = /^\s*(?:\*\*)?(?:Final verdict|VERDICT)\b/i;
const VERDICT_CANON = { APPROVED_MINOR: 'APPROVED-WITH-MINOR', CHANGES_REQUESTED: 'CHANGES-REQUESTED', CRITICAL_BLOCK: 'CRITICAL' };

// Fail closed: exactly one verdict line whose whole value is one verdict, else null.
// A line listing alternatives (`A | B`) is a template, not a verdict; trailing text makes a line ambiguous.
export function parseReviewVerdict(text) {
  if (typeof text !== 'string' || !text) return null;
  const lines = text.split(/\r?\n/);
  // Count every verdict-labelled line (valid or not) first: one valid line next to a malformed one is ambiguous.
  const labelled = lines.filter((l) => !l.includes('|') && VERDICT_LABEL.test(l));
  if (labelled.length !== 1) return null;
  const hit = VERDICT_LINE.exec(labelled[0]);
  if (!hit) return null;
  const hits = [hit];
  const pick = (re) => { for (const l of lines) { const m = re.exec(l); if (m) return m[1]; } return null; };
  const raw = hits[0][1].toUpperCase();
  return {
    verdict: VERDICT_CANON[raw] || raw,
    commit: pick(/^\s*(?:\*\*)?(?:Commit|CANDIDATE):?(?:\*\*)?\s*`?([0-9a-f]{7,40})\b/i),
    candidate: pick(/^\s*(?:\*\*)?Candidate fingerprint:?(?:\*\*)?\s*`?([0-9a-f]{64})\b/i),
    version: pick(/^\s*(?:\*\*)?Version:?(?:\*\*)?\s*`?v?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/i),
  };
}

export function buildReviewRecord({ requestKey = null, agentId = null, subagentType = null, final = null, parsed = null, executorModel = null, now = Date.now() } = {}) {
  if (!parsed?.verdict || !final) return null;
  const observedModel = str(final.model);
  // executorModel: one model or the list served to the main session (a gateway may swap models mid-session).
  const allExecutors = [...new Set((Array.isArray(executorModel) ? executorModel : [executorModel]).map((m) => str(m)).filter(Boolean))];
  const executors = allExecutors.slice(0, 8); // storage bound only; independence uses the full set
  return {
    ts: now,
    kind: 'review',
    requestKey: str(requestKey, 200),
    agentId: str(agentId, 80),
    subagentType: str(subagentType, 80),
    observedModel,
    executorModels: executors,
    independent: observedModel && allExecutors.length ? !allExecutors.includes(observedModel) : null,
    verdict: str(parsed.verdict, 40),
    commit: str(parsed.commit, 40),
    candidate: str(parsed.candidate, 64),
    version: str(parsed.version, 40),
    messageUuid: str(final.uuid, 80),
    contentSha256: str(final.contentSha256, 64),
  };
}

// Every non-synthetic assistant model in the transcript tail (bounded read). [] when unreadable.
export async function readTranscriptModels(transcriptPath, { maxBytes = 2 * 1024 * 1024 } = {}) {
  try {
    if (typeof transcriptPath !== 'string' || !transcriptPath) return [];
    const handle = await fsp.open(transcriptPath, 'r');
    let raw;
    try {
      const { size } = await handle.stat();
      const len = Math.min(size, maxBytes);
      const buf = Buffer.alloc(len);
      const { bytesRead } = await handle.read(buf, 0, len, size - len);
      raw = buf.subarray(0, bytesRead).toString('utf8');
    } finally {
      await handle.close();
    }
    const models = new Set();
    for (const line of raw.split('\n')) {
      if (!line.includes('"assistant"')) continue;
      try {
        const row = JSON.parse(line);
        const model = row?.type === 'assistant' ? row.message?.model : null;
        if (typeof model === 'string' && model && model !== '<synthetic>') models.add(model.slice(0, 120));
      } catch { /* torn or foreign line */ }
    }
    return [...models];
  } catch {
    return [];
  }
}

// Advisory review attestation at worker handback. Never throws; no row unless a verdict line exists.
export async function recordWorkerReview(root, { requestKey = null, parentTranscriptPath = null, agentId = null, subagentType = null, now = Date.now() } = {}) {
  try {
    if (!root) return false;
    const transcriptPath = subagentTranscriptPath(parentTranscriptPath, agentId);
    if (!transcriptPath) return false;
    const final = await readWorkerFinalMessage(transcriptPath);
    const parsed = final ? parseReviewVerdict(final.text) : null;
    if (!parsed) return false;
    const executorModel = await readTranscriptModels(parentTranscriptPath);
    return appendDispatchRecord(root, buildReviewRecord({ requestKey, agentId, subagentType, final, parsed, executorModel, now }));
  } catch {
    return false;
  }
}

export async function readReviewRecords(root) {
  const target = dispatchRecordPath(root);
  const out = [];
  for (const file of [`${target}.1`, target]) {
    let raw = '';
    try { raw = await fsp.readFile(file, 'utf8'); } catch { continue; }
    for (const line of raw.split('\n')) {
      if (!line) continue;
      try { const row = JSON.parse(line); if (row?.kind === 'review') out.push(row); } catch { /* skip */ }
    }
  }
  return out;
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
