// Mission metrics (WP3). Advisory only: nothing here triggers compaction.
//   pressureBand(tokens, window) -> {pct, band, advisory:true}  band: normal(<30) consolidate(30-40) prefer-compact(40-50)
//        strong-prefer(50-60) native-fallback(>60); 'unknown' on bad input. Policy bands, not hard thresholds.
//   recordCompaction({projectRoot, missionId, ts?}) -> {ok}      stores toolCallsSince previous compaction
//   noteToolCall({projectRoot, missionId}) -> {ok}               counter only (no transcript scans)
//   recordInjection(size, {projectRoot, missionId, hash?, deduped?, ts?}) -> {ok}
//   thrash({projectRoot, missionId, now?}) -> boolean            >=3 compactions in 10 min OR <5 tool calls between the last two
//   repeatedInjection({projectRoot, missionId}) -> {repeated, count, bytes}   same non-deduped hash injected consecutively
//   readMetrics(projectRoot, missionId) -> {compactions[], toolCalls, injections[]}
//   continuationEfficiency({projectRoot, missionId}) -> {missionId, workload, turns, completion, latency, duplicates}   (continuation efficiency)
//        workload     = {requirements, hash} of the mission's non-cancelled requirement texts (null when none recorded).
//        Pure derivation from the recorded journal + events; nothing is stored and nothing is estimated.
//        turns        = user prompts journaled (origin 'user'); completion = {closed, closedAt, turnsToCompletion} where completion is the
//                       mission's own goal.close with reason 'closure-verified' (null/false when the journal has none).
//        latency      = gaps between a terminal event (dispatch.end / job.end) and the next dispatch START after it: {samples, medianMs, maxMs, totalMs, gaps[]}.
//                       A gap is only measured when no dispatch of the mission is still running (otherwise nothing was idle).
//                       A background job (goal.job .. goal.job.end) counts as running work too.
//        duplicates   = dispatches repeating an earlier task+revision (same taskId@taskRevision) and AC evidence repeating
//                       an earlier AC+kind at the same task revision with a different ref. A dispatch the scheduler refused
//                       (over-cap, heavy-cap, file-conflict, owner-stop, route-blocked) never ran: it is neither a duplicate
//                       nor makes its retry one, and it neither ends nor splits an idle span.
import os from 'node:os';
import crypto from 'node:crypto';
import path from 'node:path';
import { listPrompts } from './journal.mjs';
import { missionDir, readEvents, readJsonFile, writeJsonAtomicFile } from './store.mjs';

export const THRASH_WINDOW_MS = 10 * 60 * 1000;
export const THRASH_COMPACTIONS = 3;
export const THRASH_MIN_TOOL_CALLS = 5;

export function pressureBand(tokens, window) {
  const t = Number(tokens); const w = Number(window);
  if (!Number.isFinite(t) || !Number.isFinite(w) || w <= 0 || t < 0) return { pct: null, band: 'unknown', advisory: true };
  const pct = Math.round((t / w) * 1000) / 10;
  const band = pct < 30 ? 'normal' : pct < 40 ? 'consolidate' : pct < 50 ? 'prefer-compact' : pct <= 60 ? 'strong-prefer' : 'native-fallback';
  return { pct, band, advisory: true };
}

const file = (projectRoot, mid) => path.join(missionDir(projectRoot, mid), 'metrics.json');
export function readMetrics(projectRoot, missionId) {
  const m = readJsonFile(file(projectRoot, missionId), null) || {};
  return { compactions: m.compactions || [], toolCalls: m.toolCalls || 0, injections: m.injections || [] };
}
function update({ projectRoot, missionId }, fn) {
  try { const m = readMetrics(projectRoot, missionId); fn(m); writeJsonAtomicFile(file(projectRoot, missionId), m); return { ok: true }; } catch { return { ok: false }; }
}

export function noteToolCall(ctx = {}) { return update(ctx, (m) => { m.toolCalls += 1; }); }
export function recordCompaction(ctx = {}) {
  return update(ctx, (m) => {
    m.compactions.push({ ts: ctx.ts || Date.now(), toolCallsSince: m.toolCalls });
    m.compactions = m.compactions.slice(-50);
    m.toolCalls = 0;
  });
}
export function recordInjection(size, ctx = {}) {
  return update(ctx, (m) => {
    m.injections.push({ ts: ctx.ts || Date.now(), size: Number(size) || 0, hash: ctx.hash || null, deduped: Boolean(ctx.deduped) });
    m.injections = m.injections.slice(-50);
  });
}
export function thrash({ projectRoot, missionId, now = Date.now() } = {}) {
  try {
    const { compactions } = readMetrics(projectRoot, missionId);
    if (compactions.filter((c) => now - c.ts <= THRASH_WINDOW_MS).length >= THRASH_COMPACTIONS) return true;
    return compactions.length >= 2 && compactions[compactions.length - 1].toolCallsSince < THRASH_MIN_TOOL_CALLS;
  } catch { return false; }
}
export function repeatedInjection({ projectRoot, missionId } = {}) {
  try {
    const inj = readMetrics(projectRoot, missionId).injections.filter((i) => !i.deduped && i.hash);
    const last = inj[inj.length - 1];
    if (!last) return { repeated: false, count: 0, bytes: 0 };
    let count = 0;
    for (let i = inj.length - 1; i >= 0 && inj[i].hash === last.hash; i -= 1) count += 1;
    return { repeated: count >= 2, count, bytes: last.size * count };
  } catch { return { repeated: false, count: 0, bytes: 0 }; }
}

const REFUSED = new Set(['over-cap', 'heavy-cap', 'file-conflict', 'owner-stop', 'route-blocked', 'memory-pressure']);
const median = (xs) => { if (!xs.length) return null; const a = [...xs].sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2); };

export function continuationEfficiency({ projectRoot, missionId } = {}) {
  const out = { missionId: missionId || null, workload: null, turns: 0, completion: { closed: false, closedAt: null, turnsToCompletion: null }, latency: { samples: 0, medianMs: null, maxMs: null, totalMs: 0, gaps: [] }, duplicates: { dispatches: 0, verifications: 0, items: [] } };
  try {
    if (!projectRoot || !missionId) return out;
    const events = readEvents(projectRoot, missionId);
    const prompts = listPrompts(projectRoot, missionId, { origin: 'user' });
    out.turns = prompts.length;
    // Workload identity (first req.add per id wins, like the graph reducer): the mission's own requirement set (ids are positional, so only the texts count), hashed. Two runs are the
    // same workload only when they were asked for the same requirements - turns are an outcome, never a workload.
    const reqText = new Map();
    for (const e of events) {
      if (e.kind === 'req.add' && e.data?.req?.id && !reqText.has(e.data.req.id)) reqText.set(e.data.req.id, { text: String(e.data.req.text || ''), status: e.data.req.status });
      else if (e.kind === 'req.update' && reqText.has(e.data?.id)) Object.assign(reqText.get(e.data.id), e.data.patch?.text !== undefined ? { text: String(e.data.patch.text) } : {}, e.data.patch?.status ? { status: e.data.patch.status } : {});
    }
    const texts = [...reqText.values()].filter((r) => r.status !== 'cancelled').map((r) => r.text.trim()).filter(Boolean).sort();
    if (texts.length) out.workload = { requirements: texts.length, hash: crypto.createHash('sha256').update(texts.join('\n')).digest('hex').slice(0, 16) };
    const close = events.find((e) => e.kind === 'goal.close' && e.data?.reason === 'closure-verified');
    if (close) out.completion = { closed: true, closedAt: close.ts, turnsToCompletion: prompts.filter((p) => p.ts <= close.ts).length };

    const rev = new Map(); const acTask = new Map(); const dispSeen = new Map(); const evSeen = new Map();
    const running = new Set(); const dupItems = [];
    const refused = new Set(events.filter((e) => e.kind === 'dispatch.end' && REFUSED.has(e.data?.reason)).map((e) => `${e.sessionKey}:${e.data.toolUseId}`));
    let idleSince = null;
    const revOf = (t) => rev.get(t) || 1;
    for (const e of events) {
      const d = e.data || {};
      if (e.kind === 'task.revise' && d.id) rev.set(d.id, revOf(d.id) + 1);
      else if (e.kind === 'ac.add' && d.ac?.id) acTask.set(d.ac.id, d.ac.taskId);
      else if (e.kind === 'ac.update' && (d.evidence || d.rerun) && acTask.has(d.id)) {
        const key = `${d.id}|${d.rerun || d.evidence.kind}@${acTask.get(d.id)}r${revOf(acTask.get(d.id))}`;
        const n = (evSeen.get(key) || 0) + 1; evSeen.set(key, n);
        if (n > 1) { out.duplicates.verifications += 1; dupItems.push({ type: 'verification', key, seq: e.seq }); }
      } else if (e.kind === 'dispatch' || e.kind === 'dispatch.end') {
        const sid = `${e.sessionKey}:${d.toolUseId}`;
        if (refused.has(sid)) continue; // never ran: neither work nor an end of work
        if (e.kind === 'dispatch.end') { running.delete(sid); if (!running.size) idleSince = e.ts; continue; }
        if (idleSince != null && !running.size) {
          const ms = Math.max(0, e.ts - idleSince);
          out.latency.gaps.push(ms);
        }
        idleSince = null;
        running.add(sid);
        if (d.taskId && Number.isInteger(d.taskRevision)) {
          const key = `${d.taskId}@r${d.taskRevision}`;
          const n = (dispSeen.get(key) || 0) + 1; dispSeen.set(key, n);
          if (n > 1) { out.duplicates.dispatches += 1; dupItems.push({ type: 'dispatch', key, seq: e.seq }); }
        }
      } else if (e.kind === 'goal.job.end') {
        running.delete(`${e.sessionKey}:job:${d.taskId}`);
        if (!running.size) idleSince = e.ts;
      } else if (e.kind === 'goal.job' && d.taskId) {
        running.add(`${e.sessionKey}:job:${d.taskId}`);
        idleSince = null;
      }
    }
    const gaps = out.latency.gaps;
    out.latency = { samples: gaps.length, medianMs: median(gaps), maxMs: gaps.length ? Math.max(...gaps) : null, totalMs: gaps.reduce((a, b) => a + b, 0), gaps };
    out.duplicates.items = dupItems.slice(0, 20);
  } catch { /* advisory: return what was derived */ }
  return out;
}

// Where and how a run was measured. A replay (`--replay`) is a repeated script, not work observed live.
export const measuredOn = (replay) => ({ observation: replay ? 'replay' : 'live', host: { os: `${process.platform}-${process.arch}`, cpus: os.cpus().length, memMb: Math.round(os.totalmem() / 1048576), node: process.version } });

// Deterministic comparison of two continuationEfficiency results (baseline `a`, candidate `b`). Only recorded fields are
// diffed; a side that lacks a value (null) yields delta null, never an estimate. delta = b - a (negative = candidate lower).
const dl = (x, y) => (Number.isFinite(x) && Number.isFinite(y) ? y - x : null);
export function compareEfficiency(a, b) {
  const pick = (r) => ({ turns: r?.turns ?? null, turnsToCompletion: r?.completion?.turnsToCompletion ?? null, closed: Boolean(r?.completion?.closed), latencySamples: r?.latency?.samples ?? null, medianLatencyMs: r?.latency?.medianMs ?? null, maxLatencyMs: r?.latency?.maxMs ?? null, totalLatencyMs: r?.latency?.totalMs ?? null, duplicateDispatches: r?.duplicates?.dispatches ?? null, duplicateVerifications: r?.duplicates?.verifications ?? null });
  const A = pick(a); const B = pick(b);
  const delta = {};
  for (const k of Object.keys(A)) if (k !== 'closed') delta[k] = dl(A[k], B[k]);
  // Equivalence caveats: a time/resource delta is only a like-for-like effect when both runs did the same workload and reached
  // the same observable acceptance (closed vs not). Anything else is reported, never silently compared as equal.
  // Workload = the recorded requirement-set identity (continuationEfficiency.workload), never the turn count: turns are an outcome.
  const caveats = [];
  const wa = a?.workload?.hash ?? null; const wb = b?.workload?.hash ?? null;
  if (!wa || !wb) caveats.push('workload-unrecorded');
  else if (wa !== wb) caveats.push('workload-differs');
  if (A.closed !== B.closed) caveats.push('acceptance-differs');
  for (const k of ['host', 'observation']) if ((a?.[k] || b?.[k]) && JSON.stringify(a?.[k]) !== JSON.stringify(b?.[k])) caveats.push(`${k}-${a?.[k] && b?.[k] ? 'differs' : 'unrecorded'}`);
  const comparable = caveats.length === 0;
  return { baseline: { missionId: a?.missionId ?? null, workload: a?.workload ?? null, observation: a?.observation, host: a?.host, ...A }, candidate: { missionId: b?.missionId ?? null, workload: b?.workload ?? null, observation: b?.observation, host: b?.host, ...B }, delta, comparable, caveats };
}
