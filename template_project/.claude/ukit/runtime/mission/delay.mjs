// V5-19 delay + diagnosis-time measurement. Events go into the mission journal (kinds delay.start/delay.end,
// diagnosis.failure/diagnosis.cause); event.ts is the recorded time. Nothing is estimated: an interval without both
// ends, or a diagnosis without both a failure and a cause, is reported as UNKNOWN.
//   recordDelayStart/End({projectRoot, missionId, id, reason: quota|approval|other, note?})
//   recordFailure/recordCause({projectRoot, missionId, id, text})
//   summarizeDelays(events) -> pure; summarizeMissionDelays(projectRoot, missionId)
import { appendEvent, readEventsOfKinds } from './store.mjs';
import { redactText } from './redact.mjs';

export const DELAY_REASONS = ['quota', 'approval', 'other'];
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

// Automatic quota/capacity delay (dispatch path; hosts with no hook path keep `ukit mission delay`): a failed dispatch whose
// result classifies as quota/capacity opens one `auto-quota:<toolUseId>` interval; the next completed dispatch closes every open one.
// Approval waits stay manual: no PermissionRequest/Notification hook is wired in settings.json.
const AUTO = 'auto-quota:';
export function openAutoDelays(projectRoot, missionId) {
  const open = new Set();
  for (const e of readEventsOfKinds(projectRoot, missionId, ['delay.start', 'delay.end'])) {
    const id = e?.data?.id;
    if (typeof id !== 'string' || !id.startsWith(AUTO)) continue;
    if (e.kind === 'delay.start') open.add(id); else open.delete(id);
  }
  return [...open];
}
export async function autoDelayStart({ projectRoot, missionId, toolUseId, reason = 'quota' } = {}) {
  const id = `${AUTO}${clean(toolUseId, 50)}`;
  if (openAutoDelays(projectRoot, missionId).includes(id)) return { ok: true, skipped: 'open' };
  return recordDelayStart({ projectRoot, missionId, id, reason: 'quota', note: `auto: ${clean(reason, 20)} failure on dispatch` });
}
export async function autoDelayEnd({ projectRoot, missionId } = {}) {
  const open = openAutoDelays(projectRoot, missionId);
  for (const id of open) await recordDelayEnd({ projectRoot, missionId, id, note: 'auto: next dispatch completed' });
  return { ok: true, closed: open.length };
}

const UNKNOWN = 'UNKNOWN';
export function summarizeDelays(events = []) {
  const first = (m, id, ts) => { if (!m.has(id)) m.set(id, ts); };
  const starts = new Map(); const ends = new Map(); const fails = new Map(); const causes = new Map(); const reasonOf = new Map();
  for (const e of [...events].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))) {
    const id = e?.data?.id; if (!id || !Number.isFinite(e.ts)) continue;
    if (e.kind === 'delay.start') { first(starts, id, e.ts); if (!reasonOf.has(id)) reasonOf.set(id, e.data.reason || 'other'); }
    else if (e.kind === 'delay.end') first(ends, id, e.ts);
    else if (e.kind === 'diagnosis.failure') first(fails, id, e.ts);
    else if (e.kind === 'diagnosis.cause') first(causes, id, e.ts);
  }
  const byReason = {}; const intervals = []; let open = 0;
  for (const [id, s] of starts) {
    const reason = reasonOf.get(id); const en = ends.get(id);
    const ms = en !== undefined && en >= s ? en - s : null;
    if (ms === null) open += 1;
    intervals.push({ id, reason, startedAt: new Date(s).toISOString(), endedAt: en !== undefined ? new Date(en).toISOString() : null, ms });
    byReason[reason] = (byReason[reason] || 0) + (ms || 0);
  }
  const diagnoses = [...fails].map(([id, f]) => { const c = causes.get(id); return { id, ms: c !== undefined && c >= f ? c - f : null }; });
  const known = diagnoses.filter((d) => d.ms !== null);
  return {
    intervals, openIntervals: open,
    delayMs: intervals.length ? { total: intervals.some((i) => i.ms !== null) ? intervals.reduce((a, i) => a + (i.ms || 0), 0) : UNKNOWN, byReason: Object.fromEntries(Object.entries(byReason).map(([k, v]) => [k, intervals.some((i) => i.reason === k && i.ms !== null) ? v : UNKNOWN])) } : { total: UNKNOWN, byReason: {} },
    diagnosis: { items: diagnoses, totalMs: known.length ? known.reduce((a, d) => a + d.ms, 0) : UNKNOWN, unresolved: diagnoses.length - known.length },
  };
}
export function summarizeMissionDelays(projectRoot, missionId) {
  return summarizeDelays(readEventsOfKinds(projectRoot, missionId, KINDS));
}
