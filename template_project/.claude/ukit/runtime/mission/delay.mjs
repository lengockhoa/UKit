// V5-19 delay + diagnosis-time measurement. Events go into the mission journal (kinds delay.start/delay.end,
// diagnosis.failure/diagnosis.cause); event.ts is the recorded time. Nothing is estimated: an interval without both
// ends, or a diagnosis without both a failure and a cause, is reported as UNKNOWN.
//   recordDelayStart/End({projectRoot, missionId, id, reason: DELAY_REASONS, note?})
//   recordFailure/recordCause({projectRoot, missionId, id, text})
//   summarizeDelays(events) -> pure; summarizeMissionDelays(projectRoot, missionId)
import { appendEvent, readEventsOfKinds } from './store.mjs';
import { redactText } from './redact.mjs';

// Every consequential wait keeps its own reason: an owner preference and a routine confirmation are not a required approval.
export const DELAY_REASONS = ['quota', 'approval', 'preference', 'confirmation', 'provider', 'worktree', 'resource', 'verification', 'other'];
const KINDS = ['delay.start', 'delay.end', 'diagnosis.failure', 'diagnosis.cause'];
const clean = (s, n = 200) => redactText(String(s ?? '')).text.replace(/\s+/g, ' ').trim().slice(0, n);
const nonce = () => `${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;

async function emit(projectRoot, missionId, kind, data) {
  if (!projectRoot || !missionId || !data.id) return { ok: false, reason: 'invalid' };
  const r = await appendEvent(projectRoot, missionId, { kind, dedupeKey: `${kind}:${nonce()}`, data });
  return { ok: Boolean(r?.ok), reason: r?.reason };
}
export function recordDelayStart({ projectRoot, missionId, id, reason = 'other', note = '' } = {}) {
  return emit(projectRoot, missionId, 'delay.start', { id: clean(id, 60), reason: DELAY_REASONS.includes(reason) ? reason : 'other', note: clean(note) });
}
export function recordDelayEnd({ projectRoot, missionId, id, note = '' } = {}) {
  return emit(projectRoot, missionId, 'delay.end', { id: clean(id, 60), note: clean(note) });
}
export function recordFailure({ projectRoot, missionId, id, text = '' } = {}) {
  return emit(projectRoot, missionId, 'diagnosis.failure', { id: clean(id, 60), text: clean(text) });
}
export function recordCause({ projectRoot, missionId, id, text = '' } = {}) {
  return emit(projectRoot, missionId, 'diagnosis.cause', { id: clean(id, 60), text: clean(text) });
}

// Automatic delays. quota: a failed dispatch whose result classifies as quota/capacity opens one `auto-quota:<toolUseId>` interval;
// the next completed dispatch closes every open one. approval (Claude Code/omp `Notification` hook -> mission-capture): a permission
// prompt opens `auto-approval:<session>`; the next Pre/PostToolUse(Failure) or UserPromptSubmit of that session closes it.
// Codex has no hooks: approval waits there stay manual (`ukit mission delay start approval`).
const AUTO = { quota: 'auto-quota:', approval: 'auto-approval:' };
export function openAutoDelays(projectRoot, missionId, kind = 'quota') {
  const prefix = AUTO[kind] || AUTO.quota;
  const open = new Set();
  for (const e of readEventsOfKinds(projectRoot, missionId, ['delay.start', 'delay.end'])) {
    const id = e?.data?.id;
    if (typeof id !== 'string' || !id.startsWith(prefix)) continue;
    if (e.kind === 'delay.start') open.add(id); else open.delete(id);
  }
  return [...open];
}
export async function autoDelayStart({ projectRoot, missionId, toolUseId, reason = 'quota', kind = 'quota' } = {}) {
  const id = `${AUTO[kind] || AUTO.quota}${clean(toolUseId, 50)}`;
  if (openAutoDelays(projectRoot, missionId, kind).includes(id)) return { ok: true, skipped: 'open' };
  const note = kind === 'approval' ? `auto: ${clean(reason, 60)}` : `auto: ${clean(reason, 20)} failure on dispatch`;
  return recordDelayStart({ projectRoot, missionId, id, reason: kind === 'approval' ? 'approval' : 'quota', note });
}
// `toolUseId` limits the close to that one interval: sessions sharing a mission each own their approval wait.
export async function autoDelayEnd({ projectRoot, missionId, kind = 'quota', toolUseId } = {}) {
  const own = toolUseId === undefined ? null : `${AUTO[kind] || AUTO.quota}${clean(toolUseId, 50)}`;
  const open = openAutoDelays(projectRoot, missionId, kind).filter((id) => own === null || id === own);
  for (const id of open) await recordDelayEnd({ projectRoot, missionId, id, note: kind === 'approval' ? 'auto: approval resolved' : 'auto: next dispatch completed' });
  return { ok: true, closed: open.length };
}

const UNKNOWN = 'UNKNOWN';
export function summarizeDelays(events = []) {
  const first = (m, id, ts) => { if (!m.has(id)) m.set(id, ts); };
  // An id can be used again once its interval ended (the automatic approval wait is one id per session, opened at every
  // permission prompt): each start pairs with the next end of that id. A start while one is open keeps the earlier start.
  const openStart = new Map(); const pairs = []; const fails = new Map(); const causes = new Map();
  for (const e of [...events].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))) {
    const id = e?.data?.id; if (!id || !Number.isFinite(e.ts)) continue;
    if (e.kind === 'delay.start') { if (!openStart.has(id)) { const p = { id, s: e.ts, reason: e.data.reason || 'other' }; openStart.set(id, p); pairs.push(p); } }
    else if (e.kind === 'delay.end') { const p = openStart.get(id); if (p) { p.en = e.ts; openStart.delete(id); } }
    else if (e.kind === 'diagnosis.failure') first(fails, id, e.ts);
    else if (e.kind === 'diagnosis.cause') first(causes, id, e.ts);
  }
  const byReason = {}; const counts = {}; const intervals = []; let open = 0;
  for (const { id, s, reason, en } of pairs) {
    const ms = en !== undefined && en >= s ? en - s : null;
    if (ms === null) open += 1;
    intervals.push({ id, reason, startedAt: new Date(s).toISOString(), endedAt: en !== undefined ? new Date(en).toISOString() : null, ms });
    byReason[reason] = (byReason[reason] || 0) + (ms || 0);
    counts[reason] = (counts[reason] || 0) + 1;
  }
  const diagnoses = [...fails].map(([id, f]) => { const c = causes.get(id); return { id, ms: c !== undefined && c >= f ? c - f : null }; });
  const known = diagnoses.filter((d) => d.ms !== null);
  return {
    intervals, openIntervals: open, counts,
    delayMs: intervals.length ? { total: intervals.some((i) => i.ms !== null) ? intervals.reduce((a, i) => a + (i.ms || 0), 0) : UNKNOWN, byReason: Object.fromEntries(Object.entries(byReason).map(([k, v]) => [k, intervals.some((i) => i.reason === k && i.ms !== null) ? v : UNKNOWN])) } : { total: UNKNOWN, byReason: {} },
    diagnosis: { items: diagnoses, totalMs: known.length ? known.reduce((a, d) => a + d.ms, 0) : UNKNOWN, unresolved: diagnoses.length - known.length },
  };
}
export function summarizeMissionDelays(projectRoot, missionId) {
  return summarizeDelays(readEventsOfKinds(projectRoot, missionId, KINDS));
}
